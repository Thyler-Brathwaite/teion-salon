// Pricing part 1 (P1-G, P1-H): the answers on Check. They belong to one service and are dropped
// when the service changes (FE-HAIR-03). The server checks them again; this only explains early.
import { GROUP_KEYS } from '../../content/serviceGroups.js'

export const NOT_SURE = 'not_sure'

export const HAIR_OPTIONS = {
  bundles: [
    { value: 3, label: '3 (included)' },
    { value: 4, label: '4' },
    { value: 5, label: '5' },
    { value: 6, label: '6 or more' },
  ],
  length: [
    { value: 'short', label: 'Short (above the chin)' },
    { value: 'medium', label: 'Medium (chin to shoulders)' },
    { value: 'long', label: 'Long (past the shoulders)' },
  ],
  thickness: [
    { value: 'fine', label: 'Fine' },
    { value: 'medium', label: 'Medium' },
    { value: 'thick', label: 'Thick' },
    { value: 'not_sure', label: 'Not sure' },
  ],
}

// The order the questions are asked in
export const QUESTION_ORDER = ['bundles', 'length', 'thickness']
export const questionsOf = (service) => QUESTION_ORDER.filter((q) => service?.questions?.includes(q))

const isConsultation = (service) => service?.kind === 'consultation'

// Fresh answers for a service. A consultation starts with the group it came from ticked
// (about), and remembers the service (for) until that group is unticked (FE-CNS-10). `forGroup` is the
// group of the `for` service as listed: a `for` outside `about`'s group, or not listed, is dropped (FE-BKG-17b).
export function emptyAnswers(service, { about = null, forId = null, forGroup } = {}) {
  const consult = isConsultation(service)
  if (forGroup !== undefined && forGroup !== about) forId = null
  return {
    serviceId: service?.id ?? null,
    hair: {},
    groups: consult && about && GROUP_KEYS.includes(about) ? [about] : [],
    oneVisit: null,
    about: consult ? about : null,
    forId: consult && about ? forId : null,
  }
}

const realGroups = (answers) => answers.groups.filter((g) => g !== NOT_SURE)
export const asksOneVisit = (answers) => realGroups(answers).length >= 2

// Ticking "Not sure yet" clears the groups, and a group clears "Not sure yet"; unticking the group
// the client came from drops its service; "In one visit?" goes with the second group (FE-CNS-11).
export function withGroups(answers, next) {
  const added = next.filter((g) => !answers.groups.includes(g))
  const groups = added.includes(NOT_SURE) ? [NOT_SURE] : next.filter((g) => g !== NOT_SURE)
  const forId = answers.about && groups.includes(answers.about) ? answers.forId : null
  const updated = { ...answers, groups, forId, about: forId ? answers.about : null }
  return asksOneVisit(updated) ? updated : { ...updated, oneVisit: null }
}

// { [question]: message } for what is missing; empty when Book may go ahead
export function missingAnswers(service, answers, copy) {
  const missing = {}
  for (const q of questionsOf(service)) if (answers.hair[q] == null) missing[q] = copy.chooseOne
  if (isConsultation(service)) {
    if (answers.groups.length === 0) missing.groups = copy.tickOne
    else if (asksOneVisit(answers) && !answers.oneVisit) missing.oneVisit = copy.chooseOne
  }
  return missing
}

// What the POST body adds: only the questions this service asks, and consultFor on consultations
export function answersBody(service, answers) {
  const body = {}
  const hair = Object.fromEntries(questionsOf(service).filter((q) => answers.hair[q] != null).map((q) => [q, answers.hair[q]]))
  if (Object.keys(hair).length) body.hair = hair
  if (isConsultation(service)) {
    const groups = GROUP_KEYS.filter((g) => answers.groups.includes(g))
    body.consultFor = { groups }
    if (groups.length >= 2 && answers.oneVisit) body.consultFor.oneVisit = answers.oneVisit
    if (answers.forId) body.consultFor.serviceId = answers.forId
  }
  return body
}

// Part of the booking's intent: a changed answer is a changed body, so a new key (FE-HAIR-02)
export const answersIntent = (body) => (body.hair || body.consultFor ? JSON.stringify({ h: body.hair ?? null, c: body.consultFor ?? null }) : '-')
