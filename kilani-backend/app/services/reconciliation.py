"""مطابقة آخر اليوم للمندوب: المتوقع = رصيد أول اليوم + المستلم − المباع − الهدايا − الاستبدال − الراجع للمخزن."""
from __future__ import annotations
from dataclasses import dataclass


@dataclass
class RecRow:
    product_id: str
    opening: int
    received: int
    sold: int
    gifts: int
    replaced: int
    actual: int
    perishable: bool = False
    cost_c: int = 0
    returned: int = 0           # سلّمه للمخزن (راجع سليم أو تالف) قبل القفل

    @property
    def expected(self) -> int:
        return self.opening + self.received - self.sold - self.gifts - self.replaced - self.returned

    @property
    def diff(self) -> int:
        return self.actual - self.expected

    @property
    def status(self) -> str:
        if self.expected < 0 or self.diff > 0:
            return "excess"   # زيادة (أحمر)
        if self.diff < 0:
            return "short"    # عجز (أحمر)
        return "match" if self.expected == 0 else "left"  # مطابق أخضر / متبقي معاك

    @property
    def spoil_qty(self) -> int:
        """المتبقي السليم من الصنف سريع التلف بيتعدم على حساب الشركة."""
        return self.actual if (self.perishable and self.actual > 0) else 0


def reconcile(rows: list[RecRow]) -> dict:
    bad = [r for r in rows if r.status in ("short", "excess")]
    return {
        "overall": "red" if bad else "green",
        "rows": [{"product_id": r.product_id, "expected": r.expected, "actual": r.actual, "diff": r.diff,
                  "status": r.status} for r in rows],
        "spoilage_cost_c": sum(r.spoil_qty * r.cost_c for r in rows),
        "shortage_cost_c": sum(-r.diff * r.cost_c for r in rows if r.diff < 0),
    }
