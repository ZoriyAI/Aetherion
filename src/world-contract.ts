import type {WorldOntology,WorldClassCard,WorldSpeciesCard,DiegeticEntry} from '../engine/diegetic_world_metamorphosis_v15.ts'
import type {Ability} from './classes.ts'

export type WorldProfile = WorldOntology & {
 /** Shared presentation suffix authored by the builder. Legacy rosters omit it. */
 worldQualifier?:string
 corePremise:string
 materialCulture:string
 skillAliases: Record<string,string>
 toolAliases: Record<string,string>
}
export type BackgroundCard = {
 canonicalId:string
 diegeticName:string
 playerDescription:string
 abilities:Ability[]
 skills:string[]
 gear:string
 originFeat:string
}
export type WorldRoster = {
 ontology:WorldProfile
 classes:WorldClassCard[]
 species:WorldSpeciesCard[]
 backgrounds:BackgroundCard[]
 lexicon:DiegeticEntry[]
}
export type CulturePath = 'follow'|'defy'
export type WorldChoices = {
 worldFirst?:boolean
 worldRoster?:WorldRoster
 worldId?:string
 culturePath?:CulturePath
 originBonuses?:Partial<Record<Ability,number>>
}

