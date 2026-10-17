"""Regression: laya_heads read only the referee's `endorses` key, so the point-support run (`accepted`) crashed
on Saturday 17 Oct. Run: trainer/.venv/bin/python trainer/test_laya_labels.py"""
import laya_heads as L

endorse = {"questions": {"endorses": {"instructions": "Q1"}}, "expected": {"endorses": False}}
point = {"questions": {"accepted": {"instructions": "Q2"}}, "expected": {"accepted": True}}
assert (L.label(endorse), L.question(endorse)) == (False, "Q1")
assert (L.label(point), L.question(point)) == (True, "Q2")
assert sorted(L.label(r) for r in L.balanced([point, endorse, endorse])) == [False, False, True, True]
print("ok")
