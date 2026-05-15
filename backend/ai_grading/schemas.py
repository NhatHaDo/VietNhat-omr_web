from typing import Any

from pydantic import BaseModel, Field


class AIGradeResult(BaseModel):
    student_id: str = ""
    exam_code: str = ""
    answers: dict[str, str] = Field(default_factory=dict)
    true_false: dict[str, str] = Field(default_factory=dict)
    confidence: float = 0.0
    warnings: list[str] = Field(default_factory=list)


class AIGradeResponse(AIGradeResult):
    job_id: str
    raw: dict[str, Any] = Field(default_factory=dict)
    debug: dict[str, str] = Field(default_factory=dict)
