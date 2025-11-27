import { AfterViewInit, Component, ElementRef, HostListener, OnDestroy, ViewChild } from '@angular/core';

import * as THREE from 'three';

@Component({
  selector: 'app-particle-canvas',
  imports: [],
  templateUrl: './particle-canvas.html',
  styleUrl: './particle-canvas.css',
})
export class ParticleCanvas implements AfterViewInit, OnDestroy {
  @ViewChild('threeCanvas') private canvasRef!: ElementRef;

  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private renderer!: THREE.WebGLRenderer;
  private particles!: THREE.Points;
  private animationId!: number;
  private mouse = new THREE.Vector2();
  private raycaster = new THREE.Raycaster();
  private plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private originalPositions!: Float32Array;
  private targetPositions!: Float32Array;

  /**
   * Inicializa la escena 3D y comienza el ciclo de renderizado 
   * una vez que la vista del componente está completamente cargada.
   */
  ngAfterViewInit(): void {
    this.createScene();
    this.startRenderingLoop();
  }

  /**
   * Limpia los recursos (animación, renderer, listeners) cuando el componente 
   * se destruye para evitar fugas de memoria y mejorar el rendimiento.
   */
  ngOnDestroy(): void {
    // Clean up to prevent memory leaks
    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
    }
    if (this.renderer) {
      this.renderer.dispose();
    }
  }

  /**
   * Escucha el evento de redimensionamiento de la ventana.
   * Ajusta la relación de aspecto de la cámara y el tamaño del renderer
   * para que la escena no se vea deformada.
   */
  @HostListener('window:resize')
  onWindowResize(): void {
    if (this.camera && this.renderer) {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    }
  }

  /**
   * Rastrea el movimiento del mouse.
   * Convierte las coordenadas de píxeles de la pantalla a coordenadas normalizadas 
   * de dispositivo (NDC) entre -1 y +1, que es lo que Three.js necesita.
   */
  @HostListener('window:mousemove', ['$event'])
  onMouseMove(event: MouseEvent): void {
    if (!this.canvasRef) return;
    
    const rect = this.canvasRef.nativeElement.getBoundingClientRect();
    
    // Calculate mouse position relative to the canvas
    // This handles cases where the canvas is offset or scrolled
    this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  }

  /**
   * Configura la escena de Three.js.
   * Crea la cámara, el renderer, la geometría de las partículas 
   * y sus materiales iniciales.
   */
  private velocities!: Float32Array;

  /**
   * Configura la escena de Three.js.
   * Crea la cámara, el renderer, la geometría de las partículas 
   * y sus materiales iniciales.
   */
  private createScene(): void {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
    
    this.renderer = new THREE.WebGLRenderer({ 
      canvas: this.canvasRef.nativeElement,
      alpha: true, // Allow transparency if needed
      antialias: true 
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(window.devicePixelRatio);

    // Create a geometry and add many vertices
    const geometry = new THREE.BufferGeometry();
    const vertices = [];
    for (let i = 0; i < 5000; i++) {
      vertices.push(THREE.MathUtils.randFloatSpread(10), // x
                   THREE.MathUtils.randFloatSpread(10), // y
                   THREE.MathUtils.randFloatSpread(10)); // z
    }
    
    const positionAttribute = new THREE.Float32BufferAttribute(vertices, 3);
    geometry.setAttribute('position', positionAttribute);
    
    // Store original positions for restoration
    this.originalPositions = Float32Array.from(positionAttribute.array);
    this.targetPositions = Float32Array.from(positionAttribute.array);
    this.velocities = new Float32Array(vertices.length); // Initialize velocities

    // Create the particle material with a circle texture
    const material = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.03, // Reduced size
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.8,
      map: this.createCircleTexture(),
      alphaTest: 0.5
    });

    // Create the Points object
    this.particles = new THREE.Points(geometry, material);
    this.scene.add(this.particles);
    this.camera.position.z = 5;
  }

  /**
   * Crea una textura circular suave dinámicamente usando un Canvas HTML5 invisible.
   * Esto evita tener que cargar una imagen externa para la forma de las partículas.
   */
  private createCircleTexture(): THREE.Texture {
    const canvas = document.createElement('canvas');
    canvas.width = 45;
    canvas.height = 45;
    const context = canvas.getContext('2d');
    if (context) {
      context.beginPath();
      context.arc(16, 16, 14, 0, 2 * Math.PI);
      context.fillStyle = 'white';
      context.fill();
    }
    return new THREE.CanvasTexture(canvas);
  }

  /**
   * Inicia el bucle de animación principal.
   * Utiliza requestAnimationFrame para ejecutar la función 'animate' 
   * continuamente (aprox. 60 veces por segundo).
   */
  private startRenderingLoop(): void {
    const animate = () => {
      this.animationId = requestAnimationFrame(animate);
      
      this.updateParticles();
      
      this.renderer.render(this.scene, this.camera);
    };
    animate();
  }

  /**
   * Actualiza la posición de cada partícula en cada frame.
   * Calcula la distancia de cada partícula al rayo proyectado por el mouse
   * y aplica fuerzas de repulsión o retorno según corresponda.
   */
  private updateParticles(): void {
    if (!this.particles) return;

    // Update the raycaster with current mouse position
    this.raycaster.setFromCamera(this.mouse, this.camera);
    
    const positions = this.particles.geometry.attributes['position'].array as Float32Array;
    
    // Interaction settings
    const repulsionRadius = 0.9; // Wider radius for smoother transition
    const repulsionForce = 0.15; // Much softer push (was 0.5)
    const friction = 0.92; // Smoother drift
    const springStrength = 0.02; // Gentler return to origin

    // Reusable vectors to avoid garbage collection
    const particlePos = new THREE.Vector3();
    const closestPointOnRay = new THREE.Vector3();
    const repulsionDir = new THREE.Vector3();

    for (let i = 0; i < positions.length; i += 3) {
      // Current particle position
      particlePos.set(positions[i], positions[i + 1], positions[i + 2]);

      // Calculate distance from the particle to the mouse ray (infinite line)
      this.raycaster.ray.closestPointToPoint(particlePos, closestPointOnRay);
      const distanceToRay = particlePos.distanceTo(closestPointOnRay);

      // Apply repulsion force if close
      if (distanceToRay < repulsionRadius) {
        repulsionDir.subVectors(particlePos, closestPointOnRay).normalize();
        
        // If the particle is exactly on the ray, push it randomly
        if (repulsionDir.lengthSq() === 0) {
            repulsionDir.set(Math.random() - 0.5, Math.random() - 0.5, 0).normalize();
        }

        // Force is stronger when closer
        const force = (1 - distanceToRay / repulsionRadius) * repulsionForce;
        
        this.velocities[i] += repulsionDir.x * force;
        this.velocities[i + 1] += repulsionDir.y * force;
        this.velocities[i + 2] += repulsionDir.z * force;
      }

      // Apply spring force (return to original position)
      const ox = this.originalPositions[i];
      const oy = this.originalPositions[i + 1];
      const oz = this.originalPositions[i + 2];

      this.velocities[i] += (ox - positions[i]) * springStrength;
      this.velocities[i + 1] += (oy - positions[i + 1]) * springStrength;
      this.velocities[i + 2] += (oz - positions[i + 2]) * springStrength;

      // Apply friction
      this.velocities[i] *= friction;
      this.velocities[i + 1] *= friction;
      this.velocities[i + 2] *= friction;

      // Update position
      positions[i] += this.velocities[i];
      positions[i + 1] += this.velocities[i + 1];
      positions[i + 2] += this.velocities[i + 2];
    }
    
    this.particles.geometry.attributes['position'].needsUpdate = true;
    
    // Keep the subtle rotation
    this.particles.rotation.x += 0.0005;
    this.particles.rotation.y += 0.001;
  }

}
