"""TR-1: on a tie the yes/no line is the middle of the tied range, not the lowest. Run: .venv/bin/python test_score_tune.py"""
from score_candidates import tune

# perfectly separated val set: every line from 0.21 to 0.81 ties → middle (0.51), not the lowest (0.21)
assert tune([0.1, 0.2, 0.81, 0.9], [False, False, True, True]) == 0.51
# a clear best line still wins
assert 0.45 < tune([0.1, 0.45, 0.55, 0.9], [False, False, True, True]) <= 0.55
print("ok")
