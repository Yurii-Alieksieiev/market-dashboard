import { Component, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { CardComponent } from '../../shared/components/card/card.component';
import { ButtonComponent } from '../../shared/components/button/button.component';
import { StatusPillComponent } from '../../shared/components/status-pill/status-pill.component';
import { IInstrument } from '../../interfaces/instrument.interface';
import { MarketStatus } from '../../types/market-status.type';

@Component({
  selector: 'app-dashboard',
  imports: [CommonModule, CardComponent, ButtonComponent, StatusPillComponent],
  templateUrl: './dashboard.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './dashboard.component.scss',
})
export class DashboardComponent {
  status = signal<MarketStatus>('paused');
  errorMessage =
    'Could not start the market generator. Reload the page to try again.';

  instruments: IInstrument[] = [
    {
      symbol: 'ALFA',
      lastPrice: 102.0,
      spread: 0.04,
      volume: 4210,
      vwap: 101.5,
      imbalance: 0.2,
    },
    {
      symbol: 'BETA',
      lastPrice: 99.37,
      spread: 0.02,
      volume: 3875,
      vwap: 99.62,
      imbalance: -0.35,
    },
    {
      symbol: 'GAMA',
      lastPrice: 100.81,
      spread: 0.05,
      volume: 5102,
      vwap: 100.44,
      imbalance: 0.08,
    },
    {
      symbol: 'DELT',
      lastPrice: 98.15,
      spread: 0.01,
      volume: 2964,
      vwap: 98.9,
      imbalance: -0.61,
    },
    {
      symbol: 'EPSI',
      lastPrice: null,
      spread: null,
      volume: 0,
      vwap: null,
      imbalance: null,
    },
  ];

  togglePause(): void {
    this.status.update((current) =>
      current === 'paused' ? 'running' : 'paused',
    );
  }
}
