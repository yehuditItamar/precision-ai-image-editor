"""Errors that reach the user: a stable code plus a plain-language message."""

from __future__ import annotations

MESSAGES = {
    "invalid_input": "Something is missing or wrong in the request.",
    "unsupported_format": "Please use an 8-bit PNG or a JPEG photo.",
    "selection_empty": "Select the part of the photo you want to change first.",
    "too_large": "This photo is too large. The limit is 25 MB and 40 megapixels.",
    "invalid_key": "This key was not accepted. Check that you copied the whole key.",
    "no_billing": "Your AI account has no credit for image editing. Add credit or turn on billing, then try again.",
    "quota_exceeded": "Your AI account has reached its limit for now. Wait a little and try again.",
    "provider_refused": "The AI declined this request. Try a different instruction or area.",
    "provider_timeout": "The AI took too long to answer. Please try again.",
    "provider_error": "The AI service had a problem. Please try again.",
    "edit_rejected": "The AI couldn't make a clean edit here. Try a slightly larger selection or a simpler instruction.",
    "rate_limited": "Too many requests. Wait a minute and try again.",
    "busy": "The editor is busy right now. Try again in a moment.",
    "not_found": "This edit no longer exists. Please run it again.",
    "internal": "Something went wrong on our side. Your photo was not changed.",
}
HTTP_STATUS = {
    "invalid_input": 400, "unsupported_format": 415, "selection_empty": 400, "too_large": 413,
    "invalid_key": 401, "no_billing": 402, "quota_exceeded": 429, "provider_refused": 422,
    "provider_timeout": 504, "provider_error": 502, "edit_rejected": 422, "rate_limited": 429,
    "busy": 503, "not_found": 404, "internal": 500,
}


class EditError(Exception):
    def __init__(self, code: str, message: str | None = None, *, retryable: bool = False):
        self.code = code
        self.message = message or MESSAGES[code]
        self.retryable = retryable
        super().__init__(code)

    @property
    def http_status(self) -> int:
        return HTTP_STATUS[self.code]

    def body(self) -> dict:
        return {"error": {"code": self.code, "message": self.message}}
