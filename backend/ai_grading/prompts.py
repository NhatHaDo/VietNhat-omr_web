AI_GRADING_PROMPT = """
You are grading an optical answer sheet from an image.

Return ONLY valid JSON. Do not use markdown. Do not wrap the JSON in code fences.
Do not include prose before or after the JSON.

Read visible filled bubbles and printed digits if possible.
If a value is uncertain, leave it empty and add a Vietnamese warning.
Use these exact top-level keys:
{
  "student_id": "",
  "exam_code": "",
  "answers": {},
  "true_false": {},
  "confidence": 0.0,
  "warnings": []
}

Rules:
- "student_id" is the student number/SBD if visible.
- "exam_code" is the exam code/Ma De if visible.
- "answers" maps question number strings to one of "A", "B", "C", "D", "E", or "".
- "true_false" maps question number strings to "Đúng", "Sai", or "".
- "confidence" is a number from 0 to 1.
- "warnings" is a list of short Vietnamese strings.
- If multiple bubbles are filled for one question, use "" and add a warning.
- If the image is not readable, keep fields empty and explain in warnings.
""".strip()


JSON_REPAIR_PROMPT = """
The previous response was not valid JSON.
Return the same information again as ONLY valid JSON with exactly these keys:
student_id, exam_code, answers, true_false, confidence, warnings.
No markdown. No prose. JSON only.
""".strip()
