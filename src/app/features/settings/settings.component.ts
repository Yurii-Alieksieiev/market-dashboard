import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { CardComponent } from '../../shared/components/card/card.component';
import { ButtonComponent } from '../../shared/components/button/button.component';

function integerValidator(control: AbstractControl): ValidationErrors | null {
  return control.value === null || Number.isInteger(control.value)
    ? null
    : { integer: true };
}

@Component({
  selector: 'app-settings',
  imports: [ReactiveFormsModule, CardComponent, ButtonComponent],
  templateUrl: './settings.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './settings.component.scss',
})
export class SettingsComponent {
  private fb = inject(FormBuilder);

  form = this.fb.group({
    instrumentCount: [
      5,
      [
        Validators.required,
        integerValidator,
        Validators.min(1),
        Validators.max(50),
      ],
    ],
    updatesPerBatch: [
      100,
      [
        Validators.required,
        integerValidator,
        Validators.min(1),
        Validators.max(1000),
      ],
    ],
    batchInterval: [
      500,
      [
        Validators.required,
        integerValidator,
        Validators.min(50),
        Validators.max(2000),
      ],
    ],
  });

  onApply(): void {
    if (this.form.invalid) {
      return;
    }
  }
}
