import { Component, input, ChangeDetectionStrategy } from '@angular/core';
import { MarketStatus } from '../../../types/market-status.type';

const STATUS_LABELS: Record<MarketStatus, string> = {
  running: 'Running',
  loading: 'Loading',
  paused: 'Paused',
  error: 'Error',
};

@Component({
  selector: 'app-status-pill',
  imports: [],
  templateUrl: './status-pill.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './status-pill.component.scss',
})
export class StatusPillComponent {
  status = input.required<MarketStatus>();

  get label(): string {
    return STATUS_LABELS[this.status()];
  }
}
