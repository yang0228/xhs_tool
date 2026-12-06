from __future__ import annotations
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator


class SummarizeRequest(BaseModel):
    content: str
    max_length: Optional[int] = None


class SummarizeResponse(BaseModel):
    summary: str
    key_points: list[str]


class GenerateTitlesRequest(BaseModel):
    content: str
    count: int = 5


class GenerateTitlesResponse(BaseModel):
    titles: list[str]


class RewriteRequest(BaseModel):
    content: str
    style: Optional[str] = None
    instruction: Optional[str] = None


class PolishRequest(BaseModel):
    content: str


class PolishResponse(BaseModel):
    polished: str


class OutlineRequest(BaseModel):
    materials: list[dict]


class OutlineResponse(BaseModel):
    outline: list[dict]


class CopyMaterial(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    title: str = Field(max_length=512)
    content: str = Field(min_length=1, max_length=20_000)


class XhsCopyRequest(BaseModel):
    materials: list[CopyMaterial] = Field(min_length=1, max_length=5)

    @model_validator(mode='after')
    def limit_total_length(self):
        if sum(len(item.title) + len(item.content) for item in self.materials) > 20_000:
            raise ValueError('素材标题和正文合计不能超过 20,000 字，请减少所选素材')
        return self


class XhsCopyResponse(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, strict=True, extra='forbid')
    title: str = Field(min_length=1, max_length=80)
    content: str = Field(min_length=1, max_length=4000)
