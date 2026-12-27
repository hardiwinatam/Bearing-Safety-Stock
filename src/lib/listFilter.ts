import { allAreas, countAreas, inArea, type AreaOption } from './areas'
import { allClasses, overhaulClasses, type OverhaulClass } from './overhaulClasses'

export interface ClassOption { value: OverhaulClass; count: number }

export interface ListFilter<Item> {
  /** The chosen area and class. A remembered choice that is gone, such as after an import, counts as all. */
  area: string
  overhaulClass: string
  areaOptions: AreaOption[]
  classOptions: ClassOption[]
  /** Records with any area, and with any class, under the other filter. */
  areaTotal: number
  classTotal: number
  shows: (item: Item) => boolean
  shown: Item[]
}

interface ListFilterInput<Item> {
  /** Every record on the page, so that a choice stays in the list at zero. */
  all: Item[]
  /** The records that match the search. */
  found: Item[]
  areasOf: ((item: Item) => string[]) | null
  classesOf: ((item: Item) => OverhaulClass[]) | null
  area: string
  overhaulClass: string
}

/** Filters by area and by Daily or SDM together. The numbers of each filter follow the other one. */
export function filterList<Item>({ all, found, areasOf, classesOf, area: savedArea, overhaulClass: savedClass }: ListFilterInput<Item>): ListFilter<Item> {
  const knownAreas = areasOf ? all.map(areasOf) : []
  const area = countAreas(knownAreas).some((option) => option.area === savedArea) ? savedArea : allAreas
  const known = new Set(classesOf ? all.flatMap(classesOf) : [])
  const overhaulClass = overhaulClasses.find((value) => value === savedClass && known.has(value)) ?? allClasses
  const hasArea = (item: Item) => !areasOf || inArea(areasOf(item), area)
  const hasClass = (item: Item) => !classesOf || overhaulClass === allClasses || classesOf(item).some((value) => value === overhaulClass)
  const inThisClass = found.filter(hasClass)
  const inThisArea = found.filter(hasArea)
  const counts = new Map<OverhaulClass, number>()
  if (classesOf) for (const item of inThisArea) for (const value of classesOf(item)) counts.set(value, (counts.get(value) ?? 0) + 1)
  return {
    area, overhaulClass,
    areaOptions: areasOf ? countAreas(inThisClass.map(areasOf), knownAreas) : [],
    classOptions: overhaulClasses.filter((value) => known.has(value)).map((value) => ({ value, count: counts.get(value) ?? 0 })),
    areaTotal: inThisClass.length, classTotal: inThisArea.length,
    shows: (item) => hasArea(item) && hasClass(item),
    shown: inThisArea.filter(hasClass),
  }
}
