import networkx as nx

from backend.analyse import ponts


def test_un_circuit_parallele_ne_devient_pas_un_pont():
    g = nx.MultiGraph()
    g.add_edge(1, 2, key=1, ligne_id=1, nom="P1-P2_A")
    g.add_edge(1, 2, key=2, ligne_id=2, nom="P1-P2_B")
    g.add_edge(2, 3, key=3, ligne_id=3, nom="P2-P3")
    _, critiques = ponts(g, {1: "P1", 2: "P2", 3: "P3"})
    assert [c["ligne_id"] for c in critiques] == [3]


def test_un_reseau_vide_ne_declenche_pas_une_erreur():
    assert ponts(nx.MultiGraph(), {}) == (set(), [])
