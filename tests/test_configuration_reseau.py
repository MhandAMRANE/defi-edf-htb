from backend.contingences import configuration_lignes

def test_n_moins_k_compte_les_lignes_indisponibles_et_non_les_postes_ou_equipements():
    s={"donnees":{"couvert":True},"lignes":[{"nom":str(i),"etat":etat} for i,etat in enumerate(["en_service","degrade","panne","consigne","perte","ouverte"])],"indisponibles":[{"type":"jeu_de_barres"}]}
    c=configuration_lignes(s)
    assert c["notation"]=="N−4"
    assert c["k"]==4 and c["pannes"]==2 and c["consignations"]==1
    assert c["test_ligne_supplementaire"]=="N−5"

def test_n_et_inconnu_restent_differents():
    assert configuration_lignes({"donnees":{"couvert":True},"lignes":[{"nom":"A","etat":"en_service"}]})["notation"]=="N"
    assert configuration_lignes({"donnees":{"couvert":False},"lignes":[]})["notation"]=="Indéterminée"
    assert configuration_lignes({"donnees":{"couvert":True},"lignes":[{"nom":"A","etat":"inconnu"}]})["k"] is None


def test_les_documents_et_diapos_separent_configuration_et_perte_supplementaire():
    import io
    from docx import Document
    from backend import rapport, presentation
    from test_exports import donnees
    s,_=donnees()
    html=rapport.en_html(s,sections=[])
    assert 'Configuration N−2' in html
    doc=Document(io.BytesIO(rapport.en_word(s,sections=[])))
    assert 'Configuration N−2' in '\n'.join(p.text for p in doc.paragraphs)
    deck=presentation.composer('reseau',[{'cote':'A','situation':s,'details':[],'contexte':{}}],['synthese'])
    assert any('Configuration N−2' in t for t in deck['slides'][0]['textes'])
    indicateurs=next(slide['indicateurs'] for slide in deck['slides'] if slide['type']=='indicateurs')
    assert next(i for i in indicateurs if i['libelle']=='Configuration des lignes')['a']=='N−2'
