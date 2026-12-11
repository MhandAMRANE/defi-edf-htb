"""Transport borné et validé du compositeur de présentations."""
from datetime import datetime
from typing import Annotated, Literal
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator
from backend import rapport, rapport_contexte, visualisation

def _locale(valeur):
    if valeur.tzinfo is not None:
        raise ValueError('Utiliser une heure locale Europe/Paris sans décalage UTC')
    return valeur

InstantLocal = Annotated[datetime, AfterValidator(_locale)]
Identifiant = Annotated[str, Field(min_length=1,max_length=100)]

class ConsignationPresentation(BaseModel):
    model_config = ConfigDict(extra='forbid')
    id: Identifiant
    debut: InstantLocal
    fin: InstantLocal
    motif: str = Field(default='Consignation simulée',max_length=1000)

    @model_validator(mode='after')
    def intervalle(self):
        if self.fin <= self.debut:
            raise ValueError('La fin doit être après le début')
        self.motif = visualisation.normaliser_motif(self.motif)
        return self

class ScenarioPresentation(BaseModel):
    model_config = ConfigDict(extra='forbid')
    instant: InstantLocal
    fictifs: list[Identifiant] = Field(default_factory=list,max_length=200)
    pertes: list[Identifiant] = Field(default_factory=list,max_length=200)
    restitues: list[Identifiant] = Field(default_factory=list,max_length=200)
    consignations: list[ConsignationPresentation] = Field(default_factory=list,max_length=100)

class DemandePresentation(BaseModel):
    model_config = ConfigDict(extra='forbid')
    modele: Literal['reseau','comparaison','ligne','poste'] = 'reseau'
    a: ScenarioPresentation | None = None
    b: ScenarioPresentation | None = None
    cote: Literal['a','b'] = 'a'
    sections: list[Annotated[str,Field(max_length=60)]] = Field(default_factory=lambda:['synthese','carte','indispo','coupes','alertes'],max_length=30)
    sel: str | None = Field(default=None,max_length=220)
    focus: str | None = Field(default=None,max_length=100)
    planning_debut: InstantLocal | None = None
    planning_fin: InstantLocal | None = None
    planning_etat: str = Field(default='tous',max_length=30)
    planning_recherche: str = Field(default='',max_length=500)
    planning_ids: str | None = Field(default=None,max_length=11000)

    def preparer(self):
        sections = rapport.normaliser_sections(self.sections)
        options = rapport_contexte.preparer_options(
            self.sel,self.focus,sections,planning_debut=self.planning_debut,
            planning_fin=self.planning_fin,planning_etat=self.planning_etat,
            planning_recherche=self.planning_recherche,planning_ids=self.planning_ids,
        )
        if self.modele == 'comparaison' and (self.a is None or self.b is None):
            raise ValueError('La comparaison nécessite les deux situations A et B.')
        if self.modele != 'comparaison' and getattr(self,self.cote) is None:
            raise ValueError('La situation sélectionnée doit être renseignée.')
        type_selection = (options['selection'] or {}).get('type')
        if self.modele == 'ligne' and type_selection != 'ligne':
            raise ValueError('Le modèle ligne nécessite une ligne sélectionnée.')
        if self.modele == 'poste' and type_selection not in ('poste','equipement'):
            raise ValueError('Le modèle poste nécessite un poste ou un équipement sélectionné.')
        return sections,options
