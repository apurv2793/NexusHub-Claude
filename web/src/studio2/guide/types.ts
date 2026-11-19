/** One "? Guide" step (spec: Instruction guide on every page). `target` is a data-guide value on the page. */
export interface GuideStep { area: number; title: string; youDo: string; youSee: string; target: string; test: string }
export interface Guide { page: string; areas: string[]; steps: GuideStep[] }
