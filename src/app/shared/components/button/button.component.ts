import { Component, input, ChangeDetectionStrategy } from '@angular/core';
import { ButtonType } from '../../../types/button-type.type';
import { ButtonVariant } from '../../../types/button-variant.type';

@Component({
  selector: 'app-button',
  imports: [],
  templateUrl: './button.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './button.component.scss',
})
export class ButtonComponent {
  type = input<ButtonType>('button');
  disabled = input(false);
  variant = input<ButtonVariant>('primary');
}
