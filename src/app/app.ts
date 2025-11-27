import { Component, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ParticleCanvas } from "./particle-canvas/particle-canvas";

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, ParticleCanvas],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App {
  protected readonly title = signal('animations');
}
