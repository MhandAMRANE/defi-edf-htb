import pandas as pd
import pytest
from ingestion.importer_edf import periodes_indisponibles


def test_une_lacune_horaire_ne_peut_pas_devenir_une_disponibilite():
    f = pd.DataFrame(
        {
            "timestamp": pd.to_datetime(["2027-01-01T00:00", "2027-01-01T02:00"]),
            "P1-P2": [0, 0],
        }
    )
    with pytest.raises(ValueError, match="horaire"):
        periodes_indisponibles(f)


def test_la_fin_dune_indisponibilite_horaire_est_exclusive():
    f = pd.DataFrame(
        {
            "timestamp": pd.date_range("2027-01-01", periods=3, freq="h"),
            "P1-P2": [1, 0, 0],
        }
    )
    assert periodes_indisponibles(f) == [
        ("P1-P2", pd.Timestamp("2027-01-01T01:00"), pd.Timestamp("2027-01-01T03:00"))
    ]
