"""Pydantic boundary models (API request/response shapes)."""

from __future__ import annotations

import json
from datetime import datetime
from typing import Any, Optional

from pydantic import BaseModel, ConfigDict, Field

from .models import Event, EventStatus, Source
from .timeutil import iso_local, to_local


class RecurrenceMeta(BaseModel):
    group_id: str
    freq: str  # day | week | month
    interval: int
    index: int
    total: int


class EventOut(BaseModel):
    """Event rendered for clients: local (Asia/Shanghai) ISO 8601 timestamps."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    source: Source
    source_id: str
    title: str
    description: Optional[str] = None
    start_time: datetime
    end_time: Optional[datetime] = None
    is_deadline: bool
    location: Optional[str] = None
    status: EventStatus
    priority: int
    reminder_minutes: Optional[int] = None
    all_day: bool = False
    local_override: bool = False
    #: 用户划掉/删掉（软删除）的日程：不再出现在时间线与订阅日历里
    hidden: bool = False
    updated_at: datetime
    completed_at: Optional[datetime] = None
    periods: Optional[list[int]] = None  # 真实节次 [起, 止]（1 起），教务事件才有
    #: 教务事件的授课教师与周次（卡片折叠时只显示时间+地点，展开才用得上）
    teacher: Optional[str] = None
    week: Optional[int] = None
    #: 重复任务元数据（批量生成/批量修改用）
    recurrence: Optional[RecurrenceMeta] = None
    #: 云端附加文件列表（每个不大于 100MB，支持下载与预览）
    attachments: Optional[list[dict[str, Any]]] = None
    #: 「划掉」有没有成功推回微软待办：``{"ok": bool, "error": str | None}``
    ms_sync: Optional[dict[str, Any]] = None
    #: 无截止时间待办（只在「可办事项」里出现，不进 DDL 列表 / 课表）
    is_undated: bool = False
    #: 建立时间（可办事项列表展示与排序用）
    created_at: Optional[datetime] = None

    @classmethod
    def from_event(cls, event: Event, tz: str = "Asia/Shanghai") -> "EventOut":
        def local(value: datetime | None) -> datetime | None:
            if value is None:
                return None
            rendered = iso_local(value, tz)
            return datetime.fromisoformat(rendered) if rendered else None

        return cls(
            id=event.id,
            source=Source.parse(event.source),
            source_id=event.source_id,
            title=event.title,
            description=event.description,
            start_time=local(event.start_time),  # type: ignore[arg-type]
            end_time=local(event.end_time),
            is_deadline=event.is_deadline,
            location=event.location,
            status=EventStatus(event.status),
            priority=event.priority,
            reminder_minutes=event.reminder_minutes,
            all_day=event.all_day,
            local_override=event.local_override,
            hidden=bool(event.hidden),
            # Keep subsecond precision for offline replay and rapid cross-device edits.
            updated_at=to_local(event.updated_at, tz),  # type: ignore[arg-type]
            completed_at=local(event.completed_at),
            periods=_periods_from_raw(event.raw_dict()),
            teacher=_str_from_raw(event.raw_dict(), "teacher"),
            week=_int_from_raw(event.raw_dict(), "week"),
            recurrence=_recurrence_from_raw(event.raw_dict(), event.source_id),
            attachments=_attachments_from_event(event),
            is_undated=bool(event.is_undated),
            created_at=local(event.created_at) or local(event.updated_at),
        )


def _attachments_from_event(event: Event) -> Optional[list[dict[str, Any]]]:
    if not getattr(event, "attachments", None):
        return None
    try:
        data = json.loads(event.attachments)  # type: ignore[arg-type]
        return data if isinstance(data, list) else None
    except Exception:
        return None


def _str_from_raw(raw: Any, key: str) -> Optional[str]:
    if not isinstance(raw, dict):
        return None
    value = raw.get(key)
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _int_from_raw(raw: Any, key: str) -> Optional[int]:
    if not isinstance(raw, dict):
        return None
    try:
        value = int(raw.get(key))  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None
    return value if value > 0 else None


def _periods_from_raw(raw: Any) -> Optional[list[int]]:
    """``raw["periods"]`` → ``[起, 止]``（教务事件的真实节次）。

    前端以前用「时长 ÷ 45 分钟」猜节数，含课间休息的第 1-4 节（08:30-12:00 = 210 分钟）
    会被算成 5 节 —— 这里把真实节次透出去，让界面不再猜。
    """
    if not isinstance(raw, dict):
        return None
    value = raw.get("periods")
    if not isinstance(value, (list, tuple)) or len(value) < 2:
        return None
    try:
        start, end = int(value[0]), int(value[1])
    except (TypeError, ValueError):
        return None
    if start < 1 or end < start:
        return None
    return [start, end]


def _recurrence_from_raw(raw: Any, source_id: str) -> Optional[RecurrenceMeta]:
    if not isinstance(raw, dict):
        return None
    rec = raw.get("recurrence")
    if not isinstance(rec, dict):
        return None
    try:
        group_id = str(rec.get("group_id") or "")
        if not group_id and source_id.startswith("custom-"):
            parts = source_id.split("-")
            if len(parts) >= 2:
                group_id = f"rec-{parts[1]}"
        freq = str(rec.get("freq") or "week")
        interval = int(rec.get("interval", 1))
        index = int(rec.get("index", 1))
        total = int(rec.get("total", 1))
        return RecurrenceMeta(
            group_id=group_id or "rec-unknown",
            freq=freq,
            interval=interval,
            index=index,
            total=total,
        )
    except (TypeError, ValueError):
        return None


class EventListOut(BaseModel):
    items: list[EventOut]
    total: int
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    sources: list[str] = Field(default_factory=list)


class EventCreateResultOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    items: list[EventOut]
    total: int

    # 兼容直接把返回值当单一 EventOut 使用的旧调用方
    @property
    def id(self) -> str:
        return self.items[0].id if self.items else ""

    @property
    def title(self) -> str:
        return self.items[0].title if self.items else ""


class EventCreateIn(BaseModel):
    title: str
    start_time: str  # ISO 8601; naive input is read as Asia/Shanghai
    end_time: Optional[str] = None
    description: Optional[str] = None
    location: Optional[str] = None
    is_deadline: bool = False
    #: 无截止时间待办：``start_time`` 传建立时刻即可，服务端按占位处理
    is_undated: bool = False
    reminder_minutes: Optional[int] = None
    priority: int = 5
    repeat_frequency: Optional[str] = None  # None | "day" | "week" | "month"
    repeat_interval: int = 1
    repeat_count: int = 1
    attachments: Optional[list[dict[str, Any]]] = None
    #: 客户端生成的确定性 source_id（单条或重复系列），保证客户端与服务端从创建起共享唯一确定性主键
    client_id: Optional[str] = Field(default=None, max_length=128)
    client_ids: Optional[list[str]] = None
    client_updated_at: Optional[datetime] = None


class EventPatchIn(BaseModel):
    status: Optional[EventStatus] = None
    title: Optional[str] = None
    description: Optional[str] = None
    location: Optional[str] = None
    reminder_minutes: Optional[int] = None
    priority: Optional[int] = None
    is_deadline: Optional[bool] = None
    #: 软删除开关：``true`` = 从日历里拿掉（等同 DELETE），``false`` = 恢复（撤销）
    hidden: Optional[bool] = None
    #: 改时间（本地墙钟或带时区的 ISO 都行）。``None`` = 这一项不动。
    start_time: Optional[datetime] = None
    end_time: Optional[datetime] = None
    #: ``end_time`` 传 null 表示「不改」，所以要清空结束时间得显式打开这个开关
    clear_end_time: bool = False
    #: 批量修改范围：single = 仅当前事件；all = 整个重复系列全部修改；future = 当前及后续所有重复事件
    apply_scope: Optional[str] = "single"
    #: 云端附加文件列表（每个不大于 100MB）
    attachments: Optional[list[dict[str, Any]]] = None
    #: 客户端修改时间戳标签（用于防数据倒流与 Last-Write-Wins 冲突裁决）
    client_updated_at: Optional[datetime] = None
    #: 无截止时间待办开关：``true`` = 收进「可办事项」，``false`` = 恢复成带截止的待办
    is_undated: Optional[bool] = None


class MsTaskIn(BaseModel):
    """在应用里直接给微软待办新建一条日程。"""

    title: str
    #: 本地墙钟时间；没带时区就按 settings.timezone 解释
    start: datetime
    note: Optional[str] = None
    #: 地点：待办任务没有这个字段，后端会并进备注（网页端读回来当 location 用）
    location: Optional[str] = None
    #: 时长（小时）：待办也没有这个字段，同样并进备注的 ``⏱ 1h`` 行；0 / 不填 = 不写
    duration_hours: Optional[float] = None
    list_id: Optional[str] = None  # 不填 = 这个微软账号里的第一个清单
    importance: Optional[str] = None  # low / normal / high


class SyncTriggerOut(BaseModel):
    ok: bool
    run_id: Optional[int] = None
    fetched: int = 0
    created: int = 0
    updated: int = 0
    pruned: int = 0
    duration_ms: int = 0
    message: Optional[str] = None


class ConnectorStatus(BaseModel):
    name: str
    enabled: bool
    ok: bool = True
    detail: dict[str, Any] = Field(default_factory=dict)
    error: Optional[str] = None
    last_run: Optional[datetime] = None
    fetched: int = 0


class CountsOut(BaseModel):
    total: int = 0
    pending: int = 0
    completed: int = 0
    deadlines: int = 0
    classes: int = 0
    next_7_days: int = 0
    by_source: dict[str, int] = Field(default_factory=dict)


class StatusOut(BaseModel):
    app: str
    version: str
    ok: bool
    server_time: datetime
    timezone: str
    database: dict[str, Any]
    scheduler: dict[str, Any]
    last_sync: Optional[dict[str, Any]] = None
    connectors: list[ConnectorStatus] = Field(default_factory=list)
    counts: CountsOut = Field(default_factory=CountsOut)


class DeviceFlowOut(BaseModel):
    user_code: str
    verification_uri: str
    verification_uri_complete: Optional[str] = None
    device_code: str
    expires_in: int
    interval: int
    message: str


class DeviceFlowPollOut(BaseModel):
    state: str  # pending | authorized | expired | error
    account: Optional[str] = None
    message: Optional[str] = None


class SimpleResult(BaseModel):
    ok: bool
    message: Optional[str] = None
    detail: dict[str, Any] = Field(default_factory=dict)


class UserOut(BaseModel):
    """Account rendered for the UI (never carries the password hash)."""

    id: int
    username: str
    display_name: Optional[str] = None
    role: str = "user"
    is_admin: bool = False
    is_active: bool = True
    created_at: Optional[datetime] = None
    last_login_at: Optional[datetime] = None


class RegisterIn(BaseModel):
    """Loose on purpose: format rules live in ``accounts.validate_*`` so a bad
    username answers HTTP 400 with a readable Chinese message rather than a
    pydantic 422 envelope."""

    username: str = Field(max_length=64)
    password: str = Field(max_length=200)
    display_name: Optional[str] = Field(default=None, max_length=64)
    invite_code: Optional[str] = Field(default=None, max_length=200)
    captcha_token: Optional[str] = Field(default=None, max_length=400)
    captcha_answer: Optional[str] = Field(default=None, max_length=16)


class RegistrationSettingsIn(BaseModel):
    """Admin edit of the sign-up gate (all optional; only sent fields change)."""

    invite_code: Optional[str] = Field(default=None, max_length=200)
    invite_required: Optional[bool] = None
    captcha_enabled: Optional[bool] = None
    rotate: bool = False
    clear_invite_code: bool = False


class LoginIn(BaseModel):
    username: str = Field(max_length=64)
    password: str = Field(max_length=200)


class PasswordChangeIn(BaseModel):
    old_password: str = Field(max_length=200)
    new_password: str = Field(max_length=200)


class UserPatchIn(BaseModel):
    role: Optional[str] = None
    is_active: Optional[bool] = None
