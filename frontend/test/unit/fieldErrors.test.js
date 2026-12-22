import { describe, it, expect } from 'vitest'
import { fieldErrorsFrom } from '../../src/api/fieldErrors.js'
import { ApiError } from '../../src/api/errors.js'

describe('fieldErrorsFrom', () => {
  it('keys body fields by path, first message per path, ignoring other locations', () => {
    const error = new ApiError({
      status: 400,
      code: 'VALIDATION_FAILED',
      details: {
        fields: [
          { location: 'body', path: 'phone', message: 'must be a valid phone number' },
          { location: 'body', path: 'phone', message: 'x' },
          { location: 'query', path: 'q', message: 'y' },
        ],
      },
    })
    expect(fieldErrorsFrom(error)).toEqual({ phone: 'must be a valid phone number' })
  })
  it('gives {} for any other error', () => {
    expect(fieldErrorsFrom(new ApiError({ status: 409, code: 'APPLICATION_EXISTS' }))).toEqual({})
    expect(fieldErrorsFrom(new ApiError({ status: 400, code: 'VALIDATION_FAILED' }))).toEqual({})
    expect(fieldErrorsFrom(null)).toEqual({})
  })
})
