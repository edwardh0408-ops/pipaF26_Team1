"""PRD-15: plain-English headlines for every reason, and shown rows still add up."""

import model_v2
import app as redflag
from tests.test_api import make_row


def test_plain_reason_for_every_group():
    row = make_row()
    for key in redflag.REASON_GROUPS:
        for effect in (2, -2):
            result = redflag.plain_reason(key, row, effect)
            assert result["headline"].strip()
            assert result["why"].strip()


def test_shown_signs_are_at_least_one_point_and_add_up():
    row = redflag.sic_and_count(make_row())
    probability, contributions = model_v2.predict(model_v2.build_features(row))
    result = redflag.reasons(row, contributions, probability)
    shown = result["raising"] + result["lowering"]
    assert all(abs(sign["effect_points"]) >= 1.0 for sign in shown)
    total = round(100 * model_v2.AVERAGE_PROBABILITY) + sum(sign["effect_points"] for sign in shown) + result["other_points"]
    assert total == round(100 * probability)
