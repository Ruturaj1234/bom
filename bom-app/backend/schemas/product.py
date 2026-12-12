"""Product catalogue schemas."""
from datetime import datetime
from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


class ManufacturerBase(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    country: Optional[str] = None
    website: Optional[str] = None


class ManufacturerCreate(ManufacturerBase):
    pass


class ManufacturerResponse(ManufacturerBase):
    id: str
    is_active: bool
    created_at: Optional[datetime] = None


class CategoryBase(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: Optional[str] = None
    parent_id: Optional[str] = None


class CategoryCreate(CategoryBase):
    pass


class CategoryResponse(CategoryBase):
    id: str
    is_active: bool
    created_at: Optional[datetime] = None


class ProductSpecification(BaseModel):
    """Key-value technical spec with verification status."""
    key: str
    value: Any
    unit: Optional[str] = None
    is_verified: bool = False


class ProductBase(BaseModel):
    name: str = Field(min_length=1, max_length=250)
    category_id: str
    manufacturer_id: str
    part_number: Optional[str] = None
    description: Optional[str] = None
    unit: str = "EA"
    specifications: list[ProductSpecification] = []


class ProductCreate(ProductBase):
    pass


class ProductResponse(ProductBase):
    id: str
    manufacturer_name: Optional[str] = None
    category_name: Optional[str] = None
    normalized_name: Optional[str] = None
    is_active: bool = True
    spec_verification_status: Literal["unverified", "partial", "verified"] = "unverified"
    source: Optional[str] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


class ProductSearchRequest(BaseModel):
    query: str = ""
    category_id: Optional[str] = None
    manufacturer_id: Optional[str] = None
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=20, ge=1, le=100)
    semantic: bool = False


class ProductRequestCreate(BaseModel):
    category_id: str
    suggested_name: str
    manufacturer_name: Optional[str] = None
    description: Optional[str] = None
    justification: str
    bom_id: Optional[str] = None


class ProductRequestResponse(ProductRequestCreate):
    id: str
    requester_uid: str
    requester_name: str
    status: Literal["pending", "approved", "rejected"] = "pending"
    created_at: Optional[datetime] = None
