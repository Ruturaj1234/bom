"""User / auth schemas."""
from datetime import datetime
from typing import Literal, Optional
from pydantic import BaseModel, EmailStr, Field


class UserProfile(BaseModel):
    uid: str
    email: str
    display_name: str
    role: Literal["admin", "engineer"]
    is_active: bool
    created_at: Optional[datetime] = None
    last_login: Optional[datetime] = None
    department: Optional[str] = None
    employee_id: Optional[str] = None


class CreateUserRequest(BaseModel):
    email: EmailStr
    display_name: str = Field(min_length=2, max_length=120)
    role: Literal["admin", "engineer"] = "engineer"
    department: Optional[str] = None
    employee_id: Optional[str] = None
    password: str = Field(min_length=8)


class UpdateUserRequest(BaseModel):
    display_name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    is_active: Optional[bool] = None
    department: Optional[str] = None
    employee_id: Optional[str] = None


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class TokenResponse(BaseModel):
    id_token: str
    refresh_token: str
    expires_in: str
    uid: str
    role: str
