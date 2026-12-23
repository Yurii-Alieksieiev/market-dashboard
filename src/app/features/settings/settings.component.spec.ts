import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { IProducerSettings } from '../../interfaces/producer-settings.interface';
import { MarketDataService } from '../../services/market-data.service';
import { MarketStatus } from '../../types/market-status.type';
import { SettingsComponent } from './settings.component';

// SettingsComponent only needs MarketDataService's public API. Mocking the producer
// module keeps the real Web Worker (which Jest can't run) out of the import graph.
jest.mock('../../services/producer.service', () => ({
  ProducerService: class ProducerService {},
}));

class FakeMarketData {
  readonly settings = signal<IProducerSettings>({
    instrumentCount: 5,
    updatesPerBatch: 100,
    batchInterval: 500,
  });
  readonly status = signal<MarketStatus>('running');
  readonly applySettings = jest.fn((settings: IProducerSettings) => {
    void settings;
    return Promise.resolve();
  });
}

type SettingName = 'instrumentCount' | 'updatesPerBatch' | 'batchInterval';

function createComponent(marketData = new FakeMarketData()) {
  TestBed.configureTestingModule({
    imports: [SettingsComponent],
    providers: [{ provide: MarketDataService, useValue: marketData }],
  });
  const fixture: ComponentFixture<SettingsComponent> = TestBed.createComponent(SettingsComponent);
  fixture.detectChanges();
  return { fixture, component: fixture.componentInstance, marketData };
}

function applyButton(fixture: ComponentFixture<SettingsComponent>): HTMLButtonElement {
  return fixture.nativeElement.querySelector('app-button button');
}

describe('SettingsComponent', () => {
  describe('form values', () => {
    it('starts with the settings the producer is actually running with', () => {
      const marketData = new FakeMarketData();
      marketData.settings.set({ instrumentCount: 7, updatesPerBatch: 250, batchInterval: 1200 });

      const { component } = createComponent(marketData);

      expect(component.form.getRawValue()).toEqual({
        instrumentCount: 7,
        updatesPerBatch: 250,
        batchInterval: 1200,
      });
    });

    it('is valid with the default settings', () => {
      const { component } = createComponent();

      expect(component.form.valid).toBe(true);
    });
  });

  describe.each<[SettingName, number, number]>([
    ['instrumentCount', 1, 50],
    ['updatesPerBatch', 1, 1000],
    ['batchInterval', 50, 2000],
  ])('validation of %s (allowed %i to %i)', (name, min, max) => {
    function validityOf(value: number | null): boolean {
      const { component } = createComponent();
      const control = component.form.controls[name];
      control.setValue(value as number);
      return control.valid;
    }

    it('accepts the lower and the upper limit', () => {
      expect(validityOf(min)).toBe(true);
      TestBed.resetTestingModule();
      expect(validityOf(max)).toBe(true);
    });

    it('rejects values just below and just above the range', () => {
      expect(validityOf(min - 1)).toBe(false);
      TestBed.resetTestingModule();
      expect(validityOf(max + 1)).toBe(false);
    });

    it('rejects zero and negative numbers', () => {
      expect(validityOf(0)).toBe(false);
      TestBed.resetTestingModule();
      expect(validityOf(-5)).toBe(false);
    });

    it('rejects values that are not whole numbers', () => {
      expect(validityOf(min + 0.5)).toBe(false);
    });

    it('requires a value', () => {
      expect(validityOf(null)).toBe(false);
    });
  });

  describe('applying the settings', () => {
    it('does not touch the producer while the form is being edited', () => {
      const { component, marketData } = createComponent();

      component.form.controls.instrumentCount.setValue(20);
      component.form.controls.updatesPerBatch.setValue(900);
      component.form.controls.batchInterval.setValue(60);

      expect(marketData.applySettings).not.toHaveBeenCalled();
    });

    it('sends exactly the edited values when Apply is submitted', async () => {
      const { fixture, marketData } = createComponent();
      fixture.componentInstance.form.setValue({
        instrumentCount: 10,
        updatesPerBatch: 250,
        batchInterval: 100,
      });
      fixture.detectChanges();

      fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));
      await fixture.whenStable();

      expect(marketData.applySettings).toHaveBeenCalledTimes(1);
      expect(marketData.applySettings).toHaveBeenCalledWith({
        instrumentCount: 10,
        updatesPerBatch: 250,
        batchInterval: 100,
      });
    });

    it('disables Apply and refuses to apply while the form is invalid', async () => {
      const { fixture, component, marketData } = createComponent();
      expect(applyButton(fixture).disabled).toBe(false);

      component.form.controls.batchInterval.setValue(20);
      fixture.detectChanges();
      await component.onApply();

      expect(applyButton(fixture).disabled).toBe(true);
      expect(marketData.applySettings).not.toHaveBeenCalled();
    });

    it('shows the validation message for an invalid field once it was touched', () => {
      const { fixture, component } = createComponent();
      const control = component.form.controls.instrumentCount;

      control.setValue(51);
      control.markAsTouched();
      fixture.detectChanges();

      expect(fixture.nativeElement.textContent).toContain('Enter a whole number from 1 to 50.');
    });
  });

  describe('confirmation after applying', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    function confirmation(fixture: ComponentFixture<SettingsComponent>): string | null {
      fixture.detectChanges();
      return fixture.nativeElement.querySelector('.confirmation')?.textContent?.trim() ?? null;
    }

    it('appears after a successful apply and disappears after 2.5 seconds', async () => {
      const { fixture, component } = createComponent();
      expect(confirmation(fixture)).toBeNull();

      await component.onApply();
      expect(confirmation(fixture)).toBe('Settings applied.');

      jest.advanceTimersByTime(2499);
      expect(confirmation(fixture)).toBe('Settings applied.');
      jest.advanceTimersByTime(1);
      expect(confirmation(fixture)).toBeNull();
    });

    it('is not shown when the producer failed to start', async () => {
      const marketData = new FakeMarketData();
      marketData.status.set('error');
      const { fixture, component } = createComponent(marketData);

      await component.onApply();

      expect(confirmation(fixture)).toBeNull();
    });

    it('restarts its countdown when Apply is used again', async () => {
      const { fixture, component } = createComponent();
      await component.onApply();
      jest.advanceTimersByTime(2000);

      await component.onApply();
      jest.advanceTimersByTime(2000); // 4 s after the first apply, 2 s after the second

      expect(confirmation(fixture)).toBe('Settings applied.');
      jest.advanceTimersByTime(500);
      expect(confirmation(fixture)).toBeNull();
    });
  });
});
