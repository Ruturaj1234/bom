"""BOM export endpoints — Excel and PDF."""
import io
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse

from firebase_init import get_db
from repositories.bom_repo import BomRepository
from services.auth_service import AuthenticatedUser, get_current_user

router = APIRouter(prefix="/export", tags=["Export"])


def _get_excel_bytes(bom: dict, revision: dict) -> bytes:
    """Generate Excel BOM report using openpyxl."""
    try:
        import openpyxl
        from openpyxl.styles import Font, PatternFill, Alignment, Border, Side

        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "BOM"

        # Styles
        header_fill = PatternFill("solid", fgColor="1E3A5F")
        header_font = Font(color="FFFFFF", bold=True, size=10)
        title_font = Font(bold=True, size=14)
        thin_border = Border(
            left=Side(style="thin"), right=Side(style="thin"),
            top=Side(style="thin"), bottom=Side(style="thin")
        )

        # Title row
        ws.merge_cells("A1:H1")
        ws["A1"] = f"Bill of Materials — {bom.get('project_name', 'N/A')}"
        ws["A1"].font = title_font

        # Project info
        info = [
            ("Project", bom.get("project_name", "")),
            ("Customer", bom.get("customer_name", "")),
            ("Application", bom.get("application_type", "")),
            ("BOM Type", bom.get("bom_type", "")),
            ("Status", bom.get("current_status", "")),
            ("Generated", datetime.utcnow().strftime("%Y-%m-%d %H:%M UTC")),
            ("Engineer", bom.get("owner_name", "")),
            ("Revision", revision.get("revision", 1)),
        ]
        for row_idx, (label, value) in enumerate(info, start=2):
            ws[f"A{row_idx}"] = label
            ws[f"B{row_idx}"] = str(value)
            ws[f"A{row_idx}"].font = Font(bold=True, size=10)

        start_row = 2 + len(info) + 1

        # Calculation summary
        calc = revision.get("calculation_snapshot", {})
        if calc:
            ws[f"A{start_row}"] = "ELECTRICAL CALCULATION SUMMARY"
            ws[f"A{start_row}"].font = Font(bold=True, size=11)
            start_row += 1
            calc_info = [
                ("Supply Voltage", f"{calc.get('supply_voltage', '')} V"),
                ("Total Operating Current", f"{calc.get('total_operating_current_a', '')} A"),
                ("Main Incomer Rating", f"{calc.get('main_incomer_rating_a', '')} A"),
                ("Panel IP Rating", calc.get("panel_ip_rating", "")),
            ]
            for label, value in calc_info:
                ws[f"A{start_row}"] = label
                ws[f"B{start_row}"] = value
                start_row += 1
            start_row += 1

        # BOM table headers
        headers = ["Sr.", "Category", "Description", "Manufacturer", "Product", "Part No.", "Qty", "Status"]
        for col, h in enumerate(headers, start=1):
            cell = ws.cell(row=start_row, column=col, value=h)
            cell.font = header_font
            cell.fill = header_fill
            cell.alignment = Alignment(horizontal="center")
            cell.border = thin_border
        start_row += 1

        # Line items
        line_items = revision.get("line_items_snapshot", [])
        for item in line_items:
            row_data = [
                item.get("sr_no", ""),
                item.get("category_name", ""),
                item.get("description", ""),
                item.get("manufacturer_name", ""),
                item.get("product_name", ""),
                item.get("part_number", ""),
                item.get("quantity", ""),
                item.get("status", ""),
            ]
            for col, value in enumerate(row_data, start=1):
                cell = ws.cell(row=start_row, column=col, value=value)
                cell.border = thin_border
                cell.font = Font(size=10)
                if item.get("status") == "missing":
                    cell.fill = PatternFill("solid", fgColor="FFF3CD")
            start_row += 1

        # Warnings
        warnings = calc.get("warnings", []) if calc else []
        if warnings:
            start_row += 1
            ws[f"A{start_row}"] = "WARNINGS & ASSUMPTIONS"
            ws[f"A{start_row}"].font = Font(bold=True, size=11, color="CC4400")
            start_row += 1
            for w in warnings:
                ws[f"A{start_row}"] = w
                ws[f"A{start_row}"].font = Font(size=9, italic=True)
                start_row += 1

        # Draft watermark
        if bom.get("current_status") != "approved":
            ws[f"A{start_row + 1}"] = "⚠ DRAFT — NOT FOR CONSTRUCTION USE"
            ws[f"A{start_row + 1}"].font = Font(bold=True, size=12, color="CC0000")

        # Column widths
        col_widths = [5, 20, 50, 20, 40, 20, 8, 15]
        for i, width in enumerate(col_widths, start=1):
            ws.column_dimensions[openpyxl.utils.get_column_letter(i)].width = width

        output = io.BytesIO()
        wb.save(output)
        output.seek(0)
        return output.read()

    except ImportError:
        raise HTTPException(status_code=500, detail="openpyxl not installed.")


def _get_pdf_bytes(bom: dict, revision: dict) -> bytes:
    """Generate PDF BOM report using reportlab."""
    try:
        from reportlab.lib import colors
        from reportlab.lib.pagesizes import A4, landscape
        from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
        from reportlab.lib.units import cm
        from reportlab.platypus import (
            SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer, HRFlowable
        )

        buffer = io.BytesIO()
        doc = SimpleDocTemplate(
            buffer,
            pagesize=landscape(A4),
            rightMargin=1.5 * cm,
            leftMargin=1.5 * cm,
            topMargin=1.5 * cm,
            bottomMargin=1.5 * cm,
        )

        styles = getSampleStyleSheet()
        story = []

        # Title
        story.append(Paragraph(
            f"<b>BILL OF MATERIALS</b>",
            ParagraphStyle("Title", fontSize=16, spaceAfter=4)
        ))
        story.append(Paragraph(
            f"Project: {bom.get('project_name', 'N/A')} | "
            f"Application: {bom.get('application_type', '')} | "
            f"Status: {bom.get('current_status', '').upper()}",
            styles["Normal"]
        ))
        story.append(Spacer(1, 0.3 * cm))
        story.append(HRFlowable(width="100%"))
        story.append(Spacer(1, 0.3 * cm))

        calc = revision.get("calculation_snapshot", {})
        if calc:
            calc_data = [
                ["Supply Voltage", f"{calc.get('supply_voltage', '')} V",
                 "Total Operating Current", f"{calc.get('total_operating_current_a', '')} A"],
                ["Main Incomer", f"{calc.get('main_incomer_rating_a', '')} A",
                 "Panel IP Rating", calc.get("panel_ip_rating", "")],
            ]
            calc_table = Table(calc_data, colWidths=[4 * cm, 3 * cm, 4 * cm, 3 * cm])
            calc_table.setStyle(TableStyle([
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F0F4F8")),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
                ("FONTNAME", (2, 0), (2, -1), "Helvetica-Bold"),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
            ]))
            story.append(calc_table)
            story.append(Spacer(1, 0.4 * cm))

        # BOM table
        bom_headers = ["Sr", "Category", "Description", "Manufacturer", "Product", "Part No.", "Qty", "Status"]
        table_data = [bom_headers]
        line_items = revision.get("line_items_snapshot", [])
        for item in line_items:
            table_data.append([
                str(item.get("sr_no", "")),
                item.get("category_name", "")[:20],
                item.get("description", "")[:50],
                (item.get("manufacturer_name") or "")[:20],
                (item.get("product_name") or "N/A")[:35],
                item.get("part_number", "") or "",
                str(item.get("quantity", "")),
                item.get("status", ""),
            ])

        col_widths = [1 * cm, 3.5 * cm, 7 * cm, 3.5 * cm, 5.5 * cm, 3 * cm, 1.2 * cm, 2.5 * cm]
        bom_table = Table(table_data, colWidths=col_widths, repeatRows=1)

        table_style = TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1E3A5F")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, 0), 8),
            ("FONTSIZE", (0, 1), (-1, -1), 8),
            ("GRID", (0, 0), (-1, -1), 0.3, colors.grey),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F7F9FB")]),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ])
        # Highlight missing
        for i, item in enumerate(line_items, start=1):
            if item.get("status") == "missing":
                table_style.add("BACKGROUND", (0, i), (-1, i), colors.HexColor("#FFF3CD"))
        bom_table.setStyle(table_style)
        story.append(bom_table)

        if bom.get("current_status") != "approved":
            story.append(Spacer(1, 0.5 * cm))
            story.append(Paragraph(
                "<b>⚠ DRAFT — NOT FOR CONSTRUCTION USE</b>",
                ParagraphStyle("Draft", fontSize=11, textColor=colors.red)
            ))

        doc.build(story)
        buffer.seek(0)
        return buffer.read()

    except ImportError:
        raise HTTPException(status_code=500, detail="reportlab not installed.")


@router.get("/bom/{bom_id}/excel")
async def export_bom_excel(
    bom_id: str,
    revision: int = None,
    user: AuthenticatedUser = Depends(get_current_user),
):
    db = get_db()
    repo = BomRepository(db)
    bom = repo.get_bom_secure(bom_id, user.uid, user.role)
    if not bom:
        raise HTTPException(status_code=404, detail="BOM not found.")

    rev_number = revision or bom.get("current_revision", 1)
    rev_data = repo.get_revision(bom_id, rev_number)
    if not rev_data:
        raise HTTPException(status_code=404, detail="Revision not found.")

    excel_bytes = _get_excel_bytes(bom, rev_data)
    filename = f"BOM_{bom.get('project_name', bom_id)}_rev{rev_number}.xlsx"
    filename = "".join(c for c in filename if c.isalnum() or c in "._- ")

    return StreamingResponse(
        io.BytesIO(excel_bytes),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/bom/{bom_id}/pdf")
async def export_bom_pdf(
    bom_id: str,
    revision: int = None,
    user: AuthenticatedUser = Depends(get_current_user),
):
    db = get_db()
    repo = BomRepository(db)
    bom = repo.get_bom_secure(bom_id, user.uid, user.role)
    if not bom:
        raise HTTPException(status_code=404, detail="BOM not found.")

    rev_number = revision or bom.get("current_revision", 1)
    rev_data = repo.get_revision(bom_id, rev_number)
    if not rev_data:
        raise HTTPException(status_code=404, detail="Revision not found.")

    pdf_bytes = _get_pdf_bytes(bom, rev_data)
    filename = f"BOM_{bom.get('project_name', bom_id)}_rev{rev_number}.pdf"
    filename = "".join(c for c in filename if c.isalnum() or c in "._- ")

    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
