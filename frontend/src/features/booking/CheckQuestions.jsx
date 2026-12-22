import { GROUPS } from '../../content/serviceGroups.js'
import { CheckChoices, RadioChoices } from '../../ui/Choices.jsx'
import Field from '../../ui/Field.jsx'
import { HAIR_OPTIONS, NOT_SURE, asksOneVisit, questionsOf, withGroups } from './answers.js'
import { CHECK_COPY, NOTES_MAX } from './checkCopy.js'

// Line breaks never enter the note (OD-19): Enter adds nothing, pasted breaks become spaces.
const oneLine = (text) => text.replace(/[\r\n\t]+/g, ' ')

const GROUP_OPTIONS = [...GROUPS.map((g) => ({ value: g.key, label: g.name })), { value: NOT_SURE, label: CHECK_COPY.notSureYet }]
const VISIT_OPTIONS = [
  { value: 'yes', label: CHECK_COPY.oneVisitYes },
  { value: 'separate', label: CHECK_COPY.oneVisitSeparate },
  { value: 'not_sure', label: CHECK_COPY.oneVisitNotSure },
]

// The questions on Check (pricing part 1): the hair questions the service asks, "What's it for?"
// on a consultation, and the note for every service. `refs` holds each group, by its answer key,
// so Book can move focus to the first one missing.
export default function CheckQuestions({ service, answers, onAnswers, errors = {}, refs, notes, onNotes, noteError }) {
  const consultation = service.kind === 'consultation'
  const keep = (key) => (el) => {
    if (refs) refs.current[key] = el
  }
  return (
    <div className="check-questions">
      {questionsOf(service).map((q) => (
        <RadioChoices
          key={q}
          ref={keep(q)}
          label={CHECK_COPY.questions[q]}
          hint={q === 'bundles' ? CHECK_COPY.bundlesHint : undefined}
          options={HAIR_OPTIONS[q]}
          value={answers.hair[q] ?? null}
          onChange={(value) => onAnswers({ ...answers, hair: { ...answers.hair, [q]: value } }, q)}
          error={errors[q]}
        />
      ))}
      {consultation ? (
        <>
          <CheckChoices
            ref={keep('groups')}
            label={CHECK_COPY.forLabel}
            hint={CHECK_COPY.forHint}
            options={GROUP_OPTIONS}
            value={answers.groups}
            onChange={(next) => onAnswers(withGroups(answers, next), 'groups')}
            error={errors.groups}
          />
          {asksOneVisit(answers) ? (
            <RadioChoices
              ref={keep('oneVisit')}
              label={CHECK_COPY.oneVisit}
              options={VISIT_OPTIONS}
              value={answers.oneVisit}
              onChange={(value) => onAnswers({ ...answers, oneVisit: value }, 'oneVisit')}
              error={errors.oneVisit}
            />
          ) : null}
        </>
      ) : null}
      <Field
        id="booking-notes"
        label={CHECK_COPY.noteLabel}
        hint={service.group === 'extensions' ? CHECK_COPY.noteHintExtensions : CHECK_COPY.noteHint}
        error={noteError}
        after={<p className="field-count">{CHECK_COPY.noteLeft(NOTES_MAX - notes.length)}</p>}
      >
        <textarea
          className="input input-area"
          rows={3}
          maxLength={NOTES_MAX}
          value={notes}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault()
          }}
          // On phones the sticky action bar can cover the note; bring it to the middle (FE-RSP-04)
          onFocus={(e) => e.currentTarget.scrollIntoView({ block: 'center' })}
          onChange={(e) => onNotes(oneLine(e.target.value))}
        />
      </Field>
    </div>
  )
}
