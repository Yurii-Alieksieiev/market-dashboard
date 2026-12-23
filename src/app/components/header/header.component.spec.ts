import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { HeaderComponent } from './header.component';

describe('HeaderComponent', () => {
  let fixture: ComponentFixture<HeaderComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HeaderComponent],
      providers: [provideRouter([])],
    });
    fixture = TestBed.createComponent(HeaderComponent);
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('shows the brand and links to the two pages', () => {
    const element: HTMLElement = fixture.nativeElement;
    const links = Array.from(element.querySelectorAll('nav a'));

    expect(element.querySelector('.brand')?.textContent).toContain('Market Simulator');
    expect(links.map((link) => link.textContent?.trim())).toEqual(['Dashboard', 'Settings']);
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/', '/settings']);
  });
});
