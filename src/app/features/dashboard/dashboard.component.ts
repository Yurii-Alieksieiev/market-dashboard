import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { CardComponent } from '../../shared/components/card/card.component';
import { ButtonComponent } from '../../shared/components/button/button.component';
import { StatusPillComponent } from '../../shared/components/status-pill/status-pill.component';
import { MarketDataService } from '../../services/market-data.service';

@Component({
  selector: 'app-dashboard',
  imports: [CommonModule, CardComponent, ButtonComponent, StatusPillComponent],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss',
})
export class DashboardComponent {
  private readonly marketData = inject(MarketDataService);

  readonly status = this.marketData.status;
  readonly instruments = this.marketData.instruments;
  readonly errorMessage = this.marketData.errorMessage;

  togglePause(): void {
    this.marketData.togglePause();
  }

  roundedImbalance(value: number | null): number | null {
    return value === null ? null : Number(value.toFixed(2)) + 0;
  }
}
