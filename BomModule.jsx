// src/modules/BOM/BomModule.jsx
import React, { useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../../supabaseClient";
import { generateRequiredComponents } from "./bomRules";

// ---------- Dropdown options (client requirement document se) ----------
const APPLICATION_TYPES = ["Drain", "Booster", "HVAC"];
const EFFICIENCY_TYPES = ["IE3", "IE5"];
const PANEL_TYPES = [
  { value: "STANDARD_IP54", label: "Standard - with IP54" },
  { value: "STANDARD_NO_IP", label: "Standard - without IP54" },
  { value: "NONSTD_IP65", label: "Non-Standard - with IP65" },
  { value: "NONSTD_NO_IP", label: "Non-Standard - without IP65" },
];

const BomModule = () => {
  // ---------- Form state ----------
  const [applicationType, setApplicationType] = useState("Booster");
  const [pumpCount, setPumpCount] = useState(2);
  const [motorKw, setMotorKw] = useState(5.5);
  const [efficiencyType, setEfficiencyType] = useState("IE3");
  const [panelType, setPanelType] = useState("STANDARD_IP54");

  // ---------- Result state ----------
  const [loading, setLoading] = useState(false);
  const [calc, setCalc] = useState(null);
  const [bomRows, setBomRows] = useState([]); // final table rows
  const [error, setError] = useState("");

  // ---------- Manual-entry state for missing components ----------
  const [manualInputs, setManualInputs] = useState({}); // { rowIndex: { name, make } }

  /** Ek category ke saare products DB se laata hai (manufacturer join ke saath) */
  const fetchProductsForCategory = async (categoryName) => {
    // Step 1: category_id dhoondo
    const { data: catData, error: catErr } = await supabase
      .from("product_categories")
      .select("product_category_id")
      .ilike("category_name", categoryName)
      .maybeSingle();

    if (catErr || !catData) return []; // category hi DB mein nahi hai

    // Step 2: us category ke products laao
    const { data: products, error: prodErr } = await supabase
  .from("products")
  .select("product_id, product_name, manufacturer_id, manufacturers(manufacturer_name)")
  .eq("category_id", catData.product_category_id)
  .eq("status", true);

    if (prodErr || !products) return [];
    return products;
  };

  /** Main function — form submit hote hi chalta hai */
  const handleGenerateBom = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    setBomRows([]);
    setManualInputs({});

    try {
      // Step 1: Rules chalao (koi DB call nahi, sirf calculation)
      const { calculations, items } = generateRequiredComponents({
        applicationType,
        pumpCount: Number(pumpCount),
        motorKw: Number(motorKw),
        efficiencyType,
        panelType,
      });
      setCalc(calculations);

      // Step 2: Har required item ke liye DB mein category check karo
      const rows = await Promise.all(
        items.map(async (item) => {
          const matches = await fetchProductsForCategory(item.category);
          return {
            ...item,
            matches,
            selectedProductId: matches.length > 0 ? matches[0].product_id : null,
            status: matches.length > 0 ? "found" : "missing",
          };
        })
      );

      setBomRows(rows);
    } catch (err) {
      console.error(err);
      setError("Kuch gadbad hui BOM generate karte waqt. Console check karo.");
    } finally {
      setLoading(false);
    }
  };

  /** User dropdown se koi alag product select kare to */
  const handleSelectMatch = (rowIndex, productId) => {
    setBomRows((prev) =>
      prev.map((row, i) =>
        i === rowIndex ? { ...row, selectedProductId: productId, status: "found" } : row
      )
    );
  };

  /** Missing component ke liye manual naam/make type karna */
  const handleManualInputChange = (rowIndex, field, value) => {
    setManualInputs((prev) => ({
      ...prev,
      [rowIndex]: { ...prev[rowIndex], [field]: value },
    }));
  };

  /** Manual entry ko DB mein save karo (naya product + category agar chahiye) */
  const handleAddMissingComponent = async (rowIndex) => {
    const row = bomRows[rowIndex];
    const manual = manualInputs[rowIndex];
    if (!manual || !manual.name) {
      alert("Component ka naam type karo pehle.");
      return;
    }

    try {
      // Step 1: category exist karti hai kya, nahi to bana do
      let { data: catData } = await supabase
        .from("product_categories")
        .select("product_category_id")
        .ilike("category_name", row.category)
        .maybeSingle();

      let categoryId = catData?.product_category_id;

      if (!categoryId) {
        const { data: newCat, error: newCatErr } = await supabase
          .from("product_categories")
          .insert({ category_name: row.category, status: true })
          .select()
          .single();
        if (newCatErr) throw newCatErr;
        categoryId = newCat.product_category_id;
      }

      // Step 2: manufacturer exist karta hai kya (agar diya hai)
      let manufacturerId = null;
      if (manual.make) {
        let { data: mfgData } = await supabase
          .from("manufacturers")
          .select("manufacturer_id")
          .ilike("name", manual.make)
          .maybeSingle();

        if (mfgData) {
          manufacturerId = mfgData.manufacturer_id;
        } else {
          const { data: newMfg, error: newMfgErr } = await supabase
            .from("manufacturers")
          .insert({ manufacturer_name: manual.make, status: true })
            .select()
            .single();
          if (newMfgErr) throw newMfgErr;
          manufacturerId = newMfg.manufacturer_id;
        }
      }

      // Step 3: naya product insert karo
      const { data: newProduct, error: newProductErr } = await supabase
        .from("products")
        .insert({
          product_name: manual.name,
          category_id: categoryId,
          manufacturer_id: manufacturerId,
          status: true,
        })
        .select()
        .single();
      if (newProductErr) throw newProductErr;

      // Step 4: row update karo — ab yeh "found" hai
      setBomRows((prev) =>
        prev.map((r, i) =>
          i === rowIndex
            ? {
                ...r,
                matches: [
                  { product_id: newProduct.product_id, product_name: newProduct.product_name, manufacturers: { name: manual.make || "" } },
                ],
                selectedProductId: newProduct.product_id,
                status: "found",
              }
            : r
        )
      );
    } catch (err) {
      console.error(err);
      alert("DB mein save karte waqt error aaya. Console check karo.");
    }
  };

  const missingCount = bomRows.filter((r) => r.status === "missing").length;

  return (
    <div style={{ maxWidth: 1000, margin: "0 auto", padding: "30px 20px", fontFamily: "Arial, sans-serif" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
        <h1 style={{ color: "#009966" }}>BOM Module</h1>
        <Link to="/" style={{ textDecoration: "none", color: "#555" }}>← Back to Home</Link>
      </div>

      {/* ---------------- INPUT FORM ---------------- */}
      <form
        onSubmit={handleGenerateBom}
        style={{
          background: "#f7f9f8",
          border: "1px solid #ddd",
          borderRadius: 8,
          padding: 20,
          display: "grid",
          gridTemplateColumns: "repeat(2, 1fr)",
          gap: 16,
          marginBottom: 24,
        }}
      >
        <div>
          <label style={labelStyle}>Application Type</label>
          <select value={applicationType} onChange={(e) => setApplicationType(e.target.value)} style={inputStyle}>
            {APPLICATION_TYPES.map((opt) => (
              <option key={opt} value={opt}>{opt}</option>
            ))}
          </select>
        </div>

        <div>
          <label style={labelStyle}>Number of Pumps</label>
          <input
            type="number"
            min="1"
            max="6"
            value={pumpCount}
            onChange={(e) => setPumpCount(e.target.value)}
            style={inputStyle}
          />
        </div>

        <div>
          <label style={labelStyle}>Motor kW Rating</label>
          <input
            type="number"
            step="0.1"
            min="0.1"
            value={motorKw}
            onChange={(e) => setMotorKw(e.target.value)}
            style={inputStyle}
          />
        </div>

        <div>
          <label style={labelStyle}>Motor Efficiency Type</label>
          <select value={efficiencyType} onChange={(e) => setEfficiencyType(e.target.value)} style={inputStyle}>
            {EFFICIENCY_TYPES.map((opt) => (
              <option key={opt} value={opt}>{opt}</option>
            ))}
          </select>
        </div>

        <div style={{ gridColumn: "span 2" }}>
          <label style={labelStyle}>Panel Type</label>
          <select value={panelType} onChange={(e) => setPanelType(e.target.value)} style={inputStyle}>
            {PANEL_TYPES.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>

        <div style={{ gridColumn: "span 2", textAlign: "right" }}>
          <button type="submit" disabled={loading} style={buttonStyle}>
            {loading ? "Generating..." : "Generate BOM"}
          </button>
        </div>
      </form>

      {error && <p style={{ color: "red" }}>{error}</p>}

      {/* ---------------- CALCULATION SUMMARY ---------------- */}
      {calc && (
        <div style={{ background: "#eef7f2", borderRadius: 8, padding: 16, marginBottom: 20, fontSize: 14 }}>
          <b>Calculated Values:</b>{" "}
          FLC = {calc.flc} A &nbsp;|&nbsp; Feeder Rating = {calc.feederRating} A &nbsp;|&nbsp;
          Main Incomer = {calc.mainRating} A &nbsp;|&nbsp; Starter Type = {calc.starterType} &nbsp;|&nbsp;
          Enclosure = {calc.enclosureIP}
        </div>
      )}

      {/* ---------------- MISSING ALERT ---------------- */}
      {bomRows.length > 0 && missingCount > 0 && (
        <div style={{ background: "#fff4e5", border: "1px solid #ffb300", borderRadius: 8, padding: 12, marginBottom: 16, color: "#8a5a00" }}>
          ⚠ {missingCount} component(s) missing in DB. Please  add manually below.
        </div>
      )}

      {/* ---------------- BOM TABLE ---------------- */}
      {bomRows.length > 0 && (
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead>
            <tr style={{ background: "#009966", color: "#fff" }}>
              <th style={thtd}>Sr</th>
              <th style={thtd}>Category</th>
              <th style={thtd}>Description</th>
              <th style={thtd}>Qty</th>
              <th style={thtd}>Component (from DB)</th>
              <th style={thtd}>Status</th>
            </tr>
          </thead>
          <tbody>
            {bomRows.map((row, idx) => (
              <tr key={idx} style={{ background: row.status === "missing" ? "#fff8ee" : "#fff" }}>
                <td style={thtd}>{idx + 1}</td>
                <td style={thtd}>{row.category}</td>
                <td style={thtd}>{row.description}</td>
                <td style={thtd}>{row.quantity}</td>
                <td style={thtd}>
                  {row.status === "found" ? (
                    row.matches.length > 1 ? (
                      <select
                        value={row.selectedProductId}
                        onChange={(e) => handleSelectMatch(idx, e.target.value)}
                        style={{ width: "100%" }}
                      >
                        {row.matches.map((m) => (
                          <option key={m.product_id} value={m.product_id}>
                            {m.product_name} {m.manufacturers?.manufacturer_name ? `(${m.manufacturers.manufacturer_name})` : ""}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span>
                        {row.matches[0]?.product_name}{" "}
                        {row.matches[0]?.manufacturers?.manufacturer_name ? `(${row.matches[0].manufacturers.manufacturer_name})` : ""}
                      </span>
                    )
                  ) : (
                    <div style={{ display: "flex", gap: 6 }}>
                      <input
                        placeholder="Component name"
                        value={manualInputs[idx]?.name || ""}
                        onChange={(e) => handleManualInputChange(idx, "name", e.target.value)}
                        style={{ flex: 1, padding: 4 }}
                      />
                      <input
                        placeholder="Make (optional)"
                        value={manualInputs[idx]?.make || ""}
                        onChange={(e) => handleManualInputChange(idx, "make", e.target.value)}
                        style={{ flex: 1, padding: 4 }}
                      />
                      <button type="button" onClick={() => handleAddMissingComponent(idx)} style={smallButtonStyle}>
                        Add to DB
                      </button>
                    </div>
                  )}
                </td>
                <td style={thtd}>
                  {row.status === "found" ? (
                    <span style={{ color: "#0a7a3d" }}>✔ Found</span>
                  ) : (
                    <span style={{ color: "#b36b00" }}>⚠ Missing</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
};

// ---------------- Inline styles ----------------
const labelStyle = { display: "block", marginBottom: 4, fontSize: 13, color: "#333", fontWeight: 600 };
const inputStyle = { width: "100%", padding: "8px 10px", borderRadius: 6, border: "1px solid #ccc" };
const buttonStyle = {
  background: "#009966",
  color: "#fff",
  border: "none",
  padding: "10px 24px",
  borderRadius: 6,
  cursor: "pointer",
  fontSize: 15,
};
const smallButtonStyle = {
  background: "#009966",
  color: "#fff",
  border: "none",
  padding: "4px 10px",
  borderRadius: 4,
  cursor: "pointer",
  fontSize: 12,
  whiteSpace: "nowrap",
};
const thtd = { border: "1px solid #ddd", padding: "8px 10px", textAlign: "left" };

export default BomModule;



