import { Component, OnDestroy, inject, signal } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { CardComponent } from '../../shared/components/card/card.component';
import { ButtonComponent } from '../../shared/components/button/button.component';
import { MarketDataService } from '../../services/market-data.service';

function integerValidator(control: AbstractControl): ValidationErrors | null {
  return control.value === null || Number.isInteger(control.value)
    ? null
    : { integer: true };
}

const CONFIRMATION_DURATION_MS = 2500;

@Component({
  selector: 'app-settings',
  imports: [ReactiveFormsModule, CardComponent, ButtonComponent],
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.scss',
})
export class SettingsComponent implements OnDestroy {
  private fb = inject(FormBuilder);
  private readonly marketData = inject(MarketDataService);

  private readonly currentSettings = this.marketData.settings();
  private confirmationTimeoutId: ReturnType<typeof setTimeout> | undefined;

  readonly confirmationVisible = signal(false);

  form = this.fb.nonNullable.group({
    instrumentCount: [
      this.currentSettings.instrumentCount,
      [
        Validators.required,
        integerValidator,
        Validators.min(1),
        Validators.max(50),
      ],
    ],
    updatesPerBatch: [
      this.currentSettings.updatesPerBatch,
      [
        Validators.required,
        integerValidator,
        Validators.min(1),
        Validators.max(1000),
      ],
    ],
    batchInterval: [
      this.currentSettings.batchInterval,
      [
        Validators.required,
        integerValidator,
        Validators.min(50),
        Validators.max(2000),
      ],
    ],
  });

  ngOnDestroy(): void {
    clearTimeout(this.confirmationTimeoutId);
  }

  async onApply(): Promise<void> {
    if (this.form.invalid) {
      return;
    }
    const { instrumentCount, updatesPerBatch, batchInterval } = this.form.getRawValue();
    await this.marketData.applySettings({ instrumentCount, updatesPerBatch, batchInterval });

    // Simplified version of toastr notification
    if (this.marketData.status() !== 'error') {
      clearTimeout(this.confirmationTimeoutId);
      this.confirmationVisible.set(true);
      this.confirmationTimeoutId = setTimeout(
        () => this.confirmationVisible.set(false),
        CONFIRMATION_DURATION_MS,
      );
    }
  }
}
