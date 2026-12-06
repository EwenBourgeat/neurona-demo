import numpy as np
from threadpoolctl import threadpool_limits

from analysis_engine import Engine, fit, infer_classic


def test_reproduit_le_notebook_apres_un_passage():
    engine = Engine()
    archive, _ = engine.cold[("M1",)]
    dm2 = engine.data["DM2"].assign(lot="lot2")
    prefix = dm2[dm2.passage.eq(1)]
    holdout = dm2[dm2.passage.gt(43)]
    with threadpool_limits(1):
        enc, models = fit(archive, prefix)
        for name, expected in [("table", 58.8555), ("boosting", 47.9674)]:
            levels = infer_classic(name, models[name], enc.transform(holdout), holdout)
            error = (
                abs(holdout.vrms - levels).groupby(holdout.passage).mean().mean() * 1000
            )
            assert np.isclose(error, expected, atol=0.001)


def test_nouvelle_rame_predite_avant_apprentissage():
    engine = Engine()
    campaign = engine.data["DM2"].query("passage <= 2").copy()
    campaign[["start", "stop"]] += 365 * 24 * 3600 * 1000
    altered = campaign.copy()
    altered.loc[altered.passage.eq(2), "vrms"] *= 1.5
    with threadpool_limits(1):
        report, a = engine.analyze(campaign, "Rame 3", lambda *_: None)
        _, b = engine.analyze(altered, "Rame 3", lambda *_: None)
    assert report["reference"] == ["M1", "DM2"]
    np.testing.assert_array_equal(a[["table", "boosting"]], b[["table", "boosting"]])
    assert not np.array_equal(a.vrms, b.vrms)
