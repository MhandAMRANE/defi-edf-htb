import io
import zipfile
from datetime import datetime
import pandas as pd
import pytest
from sqlalchemy import text
from backend import travaux, main
from test_api import client

@pytest.mark.parametrize("nom,contenu", [("vide.csv",b""),("invalide.xlsx",b"pas un classeur")])
def test_fichier_illisible_donne_une_erreur_metier(nom,contenu):
    with pytest.raises(ValueError):
        travaux.lire_fichier(contenu,nom)

def test_un_zip_renomme_xlsx_est_refuse():
    b=io.BytesIO()
    with zipfile.ZipFile(b,"w") as z: z.writestr("faux.txt","Pas un classeur")
    with pytest.raises(ValueError): travaux.lire_fichier(b.getvalue(),"faux.xlsx")

def test_une_date_numerique_nest_pas_un_chantier_de_1970(client):
    csv=b"ligne;debut;fin\nPoste01-Poste02_B;1;2\n"
    r=client.post("/travaux/apercu",files={"fichier":("dates.csv",csv,"text/csv")})
    assert r.status_code==200
    assert r.json()["nb_erreurs"]==1
    assert r.json()["lignes"][0]["debut"] is None

def test_le_controle_signale_les_intervalles_non_evalues_meme_sans_chantier(client):
    r=client.get("/travaux/controle",params={"debut":"2026-12-28T00:00","fin":"2027-01-04T00:00"})
    assert r.status_code==200
    d=r.json()
    assert d["couverture"]=="partielle"
    assert d["non_evalue"][0]=={"debut":"2026-12-28T00:00:00","fin":"2027-01-01T00:00:00"}
    assert d["conflits"]==[]
    hors=client.get("/travaux/controle",params={"debut":"2026-05-04T00:00","fin":"2026-05-11T00:00"}).json()
    assert hors["couverture"]=="absente"
    assert hors["instants_evalues"]==0

def test_le_controle_refuse_une_fenetre_inversee(client):
    assert client.get("/travaux/controle",params={"debut":"2027-01-04T00:00","fin":"2027-01-01T00:00"}).status_code==400

def test_un_nom_normalise_ambigu_ne_designe_pas_une_ligne_au_hasard(client):
    with main.engine.connect() as conn:
        trans=conn.begin()
        try:
            conn.execute(text("INSERT INTO lignes(nom,code) VALUES ('Audit ambigu','AUDIT_A'),('Audît ambigu','AUDIT_B')"))
            df=pd.DataFrame([dict(ligne="Audit ambigu",debut="2027-01-04 08:00",fin="2027-01-04 18:00",motif=None)])
            lignes=travaux.verifier(conn,df)
            assert lignes[0]["statut"]=="erreur"
            assert "ambigu" in " ".join(lignes[0]["messages"]).lower()
        finally: trans.rollback()

def test_remplacer_les_travaux_ne_supprime_pas_une_panne_future(client):
    with main.engine.connect() as conn:
        trans=conn.begin()
        try:
            identifiant=conn.execute(text("INSERT INTO etats_lignes(ligne_id,etat,debut,fin,source,motif) VALUES (1,'panne','2034-02-01','2034-02-02','prevision','PANNE_A_CONSERVER') RETURNING id")).scalar()
            csv=b"ligne;debut;fin\nPoste01-Poste02_B;2034-02-03 08:00;2034-02-03 18:00\n"
            travaux.importer(conn,csv,"travaux.csv",True)
            assert conn.execute(text("SELECT count(*) FROM etats_lignes WHERE id=:id"),{"id":identifiant}).scalar()==1
        finally: trans.rollback()
