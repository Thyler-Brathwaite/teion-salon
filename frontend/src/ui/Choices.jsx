import { forwardRef } from 'react'
import { Checkbox, CheckboxGroup, Label, Radio, RadioGroup, Text } from 'react-aria-components'
import '../css/ui/Choices.css'

// Labelled choice groups (pricing part 1): a radio group or a checkbox group with its label, an
// optional hint and an error, 44 px rows. State is never shown by colour alone: each row has its
// own mark. Knows nothing of the API. The ref is the group, so a caller can focus its first choice.
// options: [{ value, label }]

export const RadioChoices = forwardRef(function RadioChoices({ label, hint, options, value, onChange, error, className = '' }, ref) {
  return (
    <RadioGroup
      ref={ref}
      className={`choices ${className}`.trim()}
      value={value == null ? null : String(value)}
      onChange={(v) => onChange(options.find((o) => String(o.value) === v)?.value ?? v)}
      isInvalid={Boolean(error)}
    >
      <Label className="choices-legend">{label}</Label>
      {hint ? (
        <Text slot="description" className="choices-hint">
          {hint}
        </Text>
      ) : null}
      <div className="choices-options">
        {options.map((o) => (
          <Radio key={String(o.value)} value={String(o.value)} className="choice choice-radio">
            <span className="choice-mark" aria-hidden="true" />
            {o.label}
          </Radio>
        ))}
      </div>
      {error ? (
        <Text slot="errorMessage" className="choices-error">
          {error}
        </Text>
      ) : null}
    </RadioGroup>
  )
})

export const CheckChoices = forwardRef(function CheckChoices({ label, hint, options, value, onChange, error, className = '' }, ref) {
  return (
    <CheckboxGroup ref={ref} className={`choices ${className}`.trim()} value={value} onChange={onChange} isInvalid={Boolean(error)}>
      <Label className="choices-legend">{label}</Label>
      {hint ? (
        <Text slot="description" className="choices-hint">
          {hint}
        </Text>
      ) : null}
      <div className="choices-options">
        {options.map((o) => (
          <Checkbox key={o.value} value={o.value} className="choice choice-check">
            <span className="choice-mark" aria-hidden="true" />
            {o.label}
          </Checkbox>
        ))}
      </div>
      {error ? (
        <Text slot="errorMessage" className="choices-error">
          {error}
        </Text>
      ) : null}
    </CheckboxGroup>
  )
})
