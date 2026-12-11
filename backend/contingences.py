"""Configuration courante des lignes, distincte du test d'une perte supplémentaire."""

def configuration_lignes(situation):
    lignes = {l.get('ouvrage') or l.get('nom') or str(i): l for i, l in enumerate(situation.get('lignes', []))}.values()
    etats = [l.get('etat', 'inconnu') for l in lignes]
    connu = situation.get('donnees', {}).get('couvert', False) and bool(etats) and all(e in {'en_service','degrade','panne','perte','consigne','consigne_fictif','travaux','ouverte','hors_service'} for e in etats)
    k = sum(e not in {'en_service','degrade'} for e in etats) if connu else None
    notation = 'Indéterminée' if k is None else 'N' if k == 0 else f'N−{k}'
    return {'notation': notation, 'k': k, 'total': len(etats), 'pannes': sum(e in {'panne','perte'} for e in etats), 'consignations': sum(e in {'consigne','consigne_fictif','travaux'} for e in etats), 'test_ligne_supplementaire': f'N−{k+1}' if k is not None and k < len(etats) else None}


def description_configuration(situation):
    c = configuration_lignes(situation)
    if c['k'] is None:
        return 'Configuration des lignes indéterminée : données de disponibilité incomplètes.'
    return f"Configuration {c['notation']} : {c['k']} ligne(s) indisponible(s) sur {c['total']}, dont {c['pannes']} panne(s)/perte(s) et {c['consignations']} consignation(s)."
