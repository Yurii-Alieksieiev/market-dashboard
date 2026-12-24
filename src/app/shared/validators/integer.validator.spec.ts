import { FormControl } from '@angular/forms';
import { integerValidator } from './integer.validator';

describe('integerValidator', () => {
  it.each([0, 1, -3, 1000])('accepts the integer %p', (value) => {
    expect(integerValidator(new FormControl(value))).toBeNull();
  });

  it('accepts an empty value so that `required` can report it instead', () => {
    expect(integerValidator(new FormControl(null))).toBeNull();
  });

  it.each([1.5, -0.1, NaN, Infinity, '5', ''])('rejects %p', (value) => {
    expect(integerValidator(new FormControl(value))).toEqual({ integer: true });
  });
});
