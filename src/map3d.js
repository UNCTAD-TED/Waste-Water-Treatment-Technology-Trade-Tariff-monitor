// The explorer uses a north-up cylindrical world that wraps east–west.
// The Story retains the Equal Earth ground and preprojected 3D tariff walls.
//
// Coordinate system: d3.geoEqualEarth with scale 1 / translate 0 gives "unit"
// coordinates (x east, y south — d3 screen convention). Scene: X = x·S, Z = y·S,
// Y = up. scripts/process_wwt.py emits walls.json in the same unit coordinates.
import * as THREE from 'three';
import * as d3 from 'd3';
import * as topojson from 'topojson-client';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { CONFIG, STATE, VIEW3D, fmtPct, tariffColor, TARIFF_SCALE } from './config.js';
import { prefersReducedMotion } from './motion.js';

const S = VIEW3D.worldScale;
// unitProj takes REAL lon/lat; map geometry (TopoJSON, walls.json) is already in the
// UN map frame and is projected without rotation (see CONFIG.geoLonOffset).
const unitProj = d3.geoEqualEarth().scale(1).translate([0, 0]).rotate([-CONFIG.geoLonOffset, 0]);
// Extent of the Equal Earth sphere in unit coordinates (+2 % margin)
const UX = 2.7064 * 1.02, UY = 1.3174 * 1.02;
const deg = Math.PI / 180;
const FLAT_NORTH = -84 * deg;
const FLAT_SOUTH = 78 * deg;
const FLAT_Y = (FLAT_SOUTH + FLAT_NORTH) / 2;
const FLAT_HALF_H = (FLAT_SOUTH - FLAT_NORTH) / 2;
const WORLD = 2 * Math.PI * S;
const flatUnitProj = d3.geoEquirectangular().scale(1).translate([0, 0]);
const wrapX = (x) => THREE.MathUtils.euclideanModulo(x + WORLD / 2, WORLD) - WORLD / 2;

const hex = (c) => new THREE.Color(c);
const WHITE = new THREE.Color(0xffffff);
const SVG_NS = 'http://www.w3.org/2000/svg';

function rampGLSL() {
    return `
    uniform vec3 uC0, uC1, uC2, uC3;
    uniform float uD0, uD1, uD2, uD3;
    vec3 ramp(float v) {
        if (v <= uD1) return mix(uC0, uC1, clamp((v - uD0) / (uD1 - uD0), 0.0, 1.0));
        if (v <= uD2) return mix(uC1, uC2, (v - uD1) / (uD2 - uD1));
        return mix(uC2, uC3, clamp((v - uD2) / (uD3 - uD2), 0.0, 1.0));
    }`;
}

const WALL_VERT = `
    attribute float aTop;
    attribute float aShade;
    attribute float aCountry;
    uniform sampler2D uVals;
    uniform float uN, uT, uCap, uHmax, uHmin;
    varying float vTop, vShade, vV, vPresent, vState;
    void main() {
        vec4 d = texture2D(uVals, vec2((aCountry + 0.5) / uN, 0.5));
        float pr = d.r >= 0.0 ? 1.0 : 0.0;
        float pg = d.g >= 0.0 ? 1.0 : 0.0;
        float present = mix(pr, pg, uT);
        float v = mix(max(d.r, 0.0), max(d.g, 0.0), uT);
        float h = (uHmin + min(v, uCap) / uCap * (uHmax - uHmin)) * present;
        vec3 p = position;
        p.y = aTop * h;
        vTop = aTop; vShade = aShade; vV = v; vPresent = present; vState = d.b;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    }`;

const WALL_FRAG = `
    ${rampGLSL()}
    uniform float uOpBottom, uOpTop, uEdge;
    varying float vTop, vShade, vV, vPresent, vState;
    void main() {
        vec3 col = ramp(vV) * vShade;
        float strength = 0.45 + 0.55 * clamp(vV / 8.0, 0.0, 1.0);
        float a = mix(uOpBottom, uOpTop, vTop) * vPresent * strength;
        if (uEdge > 0.5) { col = ramp(vV) * 0.72; a = vPresent * (0.55 + 0.45 * strength); }
        // state: 0 normal · 1 hover · 2 focus · 3 dimmed · 4 hidden (outside the region in scope)
        if (vState > 3.5) discard;
        else if (vState > 2.5) a *= 0.22;
        else if (vState > 0.5) {
            // hover / focus: solid, slightly darker face and a near-black ridge
            a = uEdge > 0.5 ? 1.0 : max(a, 0.9);
            col = uEdge > 0.5 ? vec3(0.14, 0.12, 0.13) : ramp(max(vV, 2.0)) * vShade * 0.88;
        }
        if (a < 0.01) discard;
        gl_FragColor = vec4(col, a);
    }`;

const DOT_VERT = `
    varying vec2 vDotUv;
    void main() {
        vDotUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`;

const DOT_FRAG = `
    uniform vec3 uFill;
    uniform float uRadius;
    varying vec2 vDotUv;
    void main() {
        float distanceToCenter = length(vDotUv - vec2(0.5));
        float feather = fwidth(distanceToCenter) * 0.7;
        float fill = 1.0 - smoothstep(uRadius - feather, uRadius + feather, distanceToCenter);
        float alpha = 1.0 - smoothstep(0.43 - feather, 0.43 + feather, distanceToCenter);
        gl_FragColor = vec4(mix(vec3(1.0), uFill, fill), alpha);
        #include <colorspace_fragment>
    }`;

// The TopoJSON was built for planar rendering; d3-geo is spherical and treats a
// ring with the "wrong" winding as the whole globe minus the polygon. Reverse
// any polygon whose spherical area exceeds a hemisphere.
function rewind(f) {
    const g = f.geometry;
    if (!g) return f;
    const fix = (poly) => d3.geoArea({ type: 'Polygon', coordinates: poly }) > 2 * Math.PI
        ? poly.map(r => r.slice().reverse()) : poly;
    if (g.type === 'Polygon') g.coordinates = fix(g.coordinates);
    else if (g.type === 'MultiPolygon') g.coordinates = g.coordinates.map(fix);
    return f;
}

// Capture projected lines, including splits made by d3 at the antimeridian.
function projectedLines(feature, projection) {
    const lines = [];
    let line;
    d3.geoPath(projection, {
        moveTo(x, y) { line = [[x * S, y * S]]; lines.push(line); },
        lineTo(x, y) { line.push([x * S, y * S]); },
        closePath() { line.push(line[0]); },
    })(feature);
    return lines.filter(points => points.length > 1);
}

// Wrapped meshes share geometry and material with their central copy.
function disposeMeshes(group, meshes) {
    const geometries = new Set(), materials = new Set();
    for (const mesh of meshes) {
        group.remove(mesh);
        geometries.add(mesh.geometry);
        materials.add(mesh.material);
    }
    geometries.forEach(g => g?.dispose());
    materials.forEach(m => m?.dispose());
}

export const Map3D = {
    handlers: {},
    isoIndex: {},      // iso -> index in value texture
    isoList: [],
    labels: [],
    arcObjects: [],
    hoverIso: null,
    focusIso: null,
    mode: '2d',

    init(container, handlers = {}) {
        this.container = container;
        this.handlers = handlers;
        const { width, height } = container.getBoundingClientRect();

        this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.renderer.setSize(width, height);
        this.renderer.setClearColor(0x000000, 0);
        container.appendChild(this.renderer.domElement);
        this.renderer.domElement.classList.add('map3d-canvas');

        this.flowMotion = document.createElementNS(SVG_NS, 'svg');
        this.flowMotion.classList.add('map3d-flow-motion');
        this.flowMotion.setAttribute('aria-hidden', 'true');
        Object.assign(this.flowMotion.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none' });
        container.appendChild(this.flowMotion);

        this.labelRenderer = new CSS2DRenderer();
        this.labelRenderer.setSize(width, height);
        this.labelRenderer.domElement.className = 'map3d-labels';
        container.appendChild(this.labelRenderer.domElement);

        this.scene = new THREE.Scene();
        this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -5000, 5000);
        this._setupControls();
        this._fitFrustum(width, height);
        this.resetView(false);

        this.raycaster = new THREE.Raycaster();
        this.raycaster.params.Line2 = { threshold: 6 };
        this.pointer = new THREE.Vector2();

        this.groundGroup = new THREE.Group();
        this.wallGroup = new THREE.Group();
        this.arcGroup = new THREE.Group();
        this.nodeGroup = new THREE.Group();
        this.guideGroup = new THREE.Group();
        this.scene.add(this.groundGroup, this.wallGroup, this.guideGroup, this.nodeGroup, this.arcGroup);

        this._buildGround();
        this._buildWalls();
        this._buildRuler();
        this._bindPointer();

        new ResizeObserver(() => this.resize()).observe(container);
        // On-demand rendering: the scene is static, so redraw only when something changes
        // (keeps software-GL machines responsive and saves battery elsewhere).
        this._dirty = true;
        this.renderer.setAnimationLoop(() => this._tick());
    },

    // ── Camera & controls ─────────────────────────────────────────────
    _setupControls() {
        const c = new OrbitControls(this.camera, this.labelRenderer.domElement);
        c.enableDamping = true;
        c.dampingFactor = 0.12;
        c.screenSpacePanning = false;
        c.zoomToCursor = true;
        c.maxZoom = 14;
        c.minPolarAngle = VIEW3D.polarRangeDeg[0] * deg;
        c.maxPolarAngle = VIEW3D.polarRangeDeg[1] * deg;
        c.minAzimuthAngle = -VIEW3D.azimuthRangeDeg * deg;
        c.maxAzimuthAngle = VIEW3D.azimuthRangeDeg * deg;
        c.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
        c.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
        c.addEventListener('change', () => this._clampTarget());
        c.addEventListener('start', () => this._fly?.stop());
        this.controls = c;
    },

    _clampTarget() {
        const t = this.controls.target;
        if (this._flatProjection) {
            const cam = this.camera;
            // Preserve the latitude padding visible in the full-world frame. It
            // gives pointer-centred zoom vertical room from the first wheel tick.
            const frame = Math.max(FLAT_HALF_H * S, cam.top / this.controls.minZoom);
            const half = Math.max(0, frame - cam.top / cam.zoom);
            const mid = FLAT_Y * S;
            const x = wrapX(t.x), z = THREE.MathUtils.clamp(t.z, mid - half, mid + half);
            cam.position.x += x - t.x;
            cam.position.z += z - t.z;
            t.set(x, 0, z);
            return;
        }
        let mx = UX * S, mz = UY * S;
        if (STATE.lens !== 'story') {
            const cam = this.camera;
            // At full extent the world stays centered. Zooming in opens room to pan.
            mx = Math.max(0, mx - cam.right / cam.zoom);
            mz = Math.max(0, mz - cam.top / cam.zoom);
        }
        const cx = THREE.MathUtils.clamp(t.x, -mx, mx), cz = THREE.MathUtils.clamp(t.z, -mz, mz);
        if (cx !== t.x || cz !== t.z || t.y !== 0) {
            const dx = cx - t.x, dz = cz - t.z;
            t.set(cx, 0, cz);
            this.camera.position.x += dx;
            this.camera.position.z += dz;
        }
    },

    _fitFrustum(w, h) {
        const aspect = w / Math.max(h, 1);
        const elev = VIEW3D.elevationDeg * deg;
        const story = STATE.lens === 'story';
        const needW = (this._flatProjection ? Math.PI : UX) * S;
        const needH = this._flatProjection ? FLAT_HALF_H * S
            : story ? (UY * S * Math.sin(elev) + VIEW3D.wallMaxHeight * Math.cos(elev)) * 1.04 : UY * S;
        let halfW = needW, halfH = needW / aspect;
        if (halfH < needH) { halfH = needH; halfW = halfH * aspect; }
        this.controls.minZoom = story ? 0.5 : VIEW3D.defaultZoom;
        this.camera.zoom = Math.max(this.controls.minZoom, this.camera.zoom);
        Object.assign(this.camera, { left: -halfW, right: halfW, top: halfH, bottom: -halfH });
        this.camera.updateProjectionMatrix();
        this._clampTarget();
    },

    // Narrow / portrait screens: the frustum is width-limited, so zoom in to use the height.
    mobileZoomFactor() {
        const { width, height } = this.container.getBoundingClientRect();
        return width / Math.max(height, 1) < 1 ? 1.5 : 1;   // region zoom multiplier
    },

    resetView(animate = true) {
        const polar = (90 - this.viewElev()) * deg;
        const r = 1500;
        const target = new THREE.Vector3(0, 0, this._flatProjection ? FLAT_Y * S : 0);
        const pos = target.clone().add(new THREE.Vector3(0, r * Math.cos(polar), r * Math.sin(polar)));
        this._flyTo(target, pos, VIEW3D.defaultZoom, animate);
    },

    zoomBy(factor) {
        const cam = this.camera;
        const zoom = THREE.MathUtils.clamp(cam.zoom * factor, this.controls.minZoom, this.controls.maxZoom);
        if (zoom === cam.zoom) return;
        this._fly?.stop();
        cam.zoom = zoom;
        cam.updateProjectionMatrix();
        this._clampTarget();
        this.invalidate();
    },

    // Current camera elevation: the 2D view is top-down, 'Top' is 80°, default 3D is 52°
    viewElev() {
        if (this.mode === '2d') return this._flatProjection ? 90 : 89.9;
        return this.flat ? VIEW3D.topViewElevationDeg : VIEW3D.elevationDeg;
    },

    _applyElevation(animate = true) {
        const e = this.viewElev();
        const locked = this.mode === '2d' || this.flat;
        const polar = (90 - e) * deg;
        this.controls.minPolarAngle = locked ? polar : VIEW3D.polarRangeDeg[0] * deg;
        this.controls.maxPolarAngle = locked ? polar : VIEW3D.polarRangeDeg[1] * deg;
        // Top-down views keep north up (no azimuth rotation)
        this.controls.minAzimuthAngle = this.mode === '2d' ? 0 : -VIEW3D.azimuthRangeDeg * deg;
        this.controls.maxAzimuthAngle = this.mode === '2d' ? 0 : VIEW3D.azimuthRangeDeg * deg;
        this.controls.enableRotate = !locked;
        this.controls.touches.TWO = locked ? THREE.TOUCH.DOLLY_PAN : THREE.TOUCH.DOLLY_ROTATE;
        const t = this.controls.target.clone();
        const pos = t.clone().add(new THREE.Vector3(0, 1500 * Math.cos(polar), 1500 * Math.sin(polar)));
        this._flyTo(t, pos, this.camera.zoom, animate);
    },

    setFlat(flat) {
        this.flat = flat;
        this._applyElevation();
    },

    // '2d': flat top-down map, walls hidden (tariff is carried by the importer circles) · '3d': tariff walls
    setMode(mode, animate = true) {
        this.invalidate();
        this._syncMapProjection();
        this.mode = mode;
        this.wallGroup.visible = mode !== '2d';
        this.guideGroup.visible = mode !== '2d';
        this._applyElevation(animate);
        this.setWallLabels(this._wallLabelIsos || []);
        this._buildFocusGuides();
    },

    focusLonLat(lon, lat, zoom, animate = true) {
        const [x, y] = this._projectLonLat([lon, lat]);
        const target = new THREE.Vector3(x * S, 0, y * S);
        const off = this.camera.position.clone().sub(this.controls.target);
        this._flyTo(target, target.clone().add(off), zoom, animate);
    },

    // Centre a real lon/lat in the part of the map not covered on the left (text column) or at the bottom (sheet),
    // seen from the given elevation with north up. The camera flies there (the tilt animates with it).
    frameLonLat(lon, lat, zoom, padLeftPx = 0, padBottomPx = 0, animate = true, ms = 1400, elevationDeg = this.viewElev()) {
        const [x, y] = this._projectLonLat([lon, lat]);
        const p = new THREE.Vector3(x * S, 0, y * S);
        const { width } = this.container.getBoundingClientRect();
        const polar = (90 - elevationDeg) * deg;
        const off = new THREE.Vector3(0, 1500 * Math.cos(polar), 1500 * Math.sin(polar));
        const unitsPerPx = (this.camera.right - this.camera.left) / zoom / width;
        const sinElev = Math.max(0.2, Math.sin(elevationDeg * deg));
        const target = p.clone()
            .add(new THREE.Vector3(-padLeftPx / 2 * unitsPerPx, 0, 0))
            .add(new THREE.Vector3(0, 0, padBottomPx / 2 * unitsPerPx / sinElev));
        this._flyTo(target, target.clone().add(off), zoom, animate, ms);
    },

    // Fit a real [west, south, east, north] box into the part of the map not covered by what lies on it (pad, px),
    // with room above it for the walls; seen from the current elevation with north up. `align` says how the spare room
    // is split: [share left of the box, share above it] (0.5 = centred). `clear`: px of spare height to leave below the
    // box first (for what lies there), where there is height to spare.
    frameBox([w, s, e, n], { top = 0, right = 0, bottom = 0, left = 0 } = {}, animate = true, [ax, ay] = [0.5, 0.5], clear = 0) {
        const edge = d3.range(13).flatMap((i) => {
            const lon = w + (e - w) * i / 12, lat = s + (n - s) * i / 12;
            return [[lon, s], [lon, n], [w, lat], [e, lat]];
        }).map(p => this._projectLonLat(p));
        const [x0, x1] = d3.extent(edge, p => p[0] * S), [z0, z1] = d3.extent(edge, p => p[1] * S);
        const elev = this.viewElev();
        const sin = Math.sin(elev * deg), cos = Math.cos(elev * deg);
        const { width, height } = this.container.getBoundingClientRect();
        const upp = (this.camera.right - this.camera.left) / width;          // scene units per px at zoom 1
        const head = VIEW3D.wallMaxHeight * 0.6 * cos;                       // few walls at the northern edge are full height
        const zoom = THREE.MathUtils.clamp(Math.min((width - left - right) * upp / (x1 - x0),
            (height - top - bottom) * upp / ((z1 - z0) * sin + head)), this.controls.minZoom, this.controls.maxZoom);
        const u = upp / zoom;                                                // scene units per px
        const boxLeft = left + (width - left - right - (x1 - x0) / u) * ax;  // where the box's edges land on screen (px)
        const spare = height - top - bottom - ((z1 - z0) * sin + head) / u;
        const boxTop = top + Math.max(0, spare - clear) * ay;
        const target = new THREE.Vector3(x0 - (boxLeft - width / 2) * u, 0, z0 - ((boxTop - height / 2) * u + head) / sin);
        const polar = (90 - elev) * deg;
        this._flyTo(target, target.clone().add(new THREE.Vector3(0, 1500 * Math.cos(polar), 1500 * Math.sin(polar))), zoom, animate);
    },

    // Zoom at which the whole world fits a box of the given size (px) inside the map
    fitZoom(wPx, hPx, elevationDeg = this.viewElev()) {
        const { width, height } = this.container.getBoundingClientRect();
        const worldW = this._flatProjection ? WORLD : 2 * UX * S;
        const worldH = 2 * (this._flatProjection ? FLAT_HALF_H : UY) * S * Math.max(0.3, Math.sin(elevationDeg * deg));
        const zx = (this.camera.right - this.camera.left) / width * wPx / worldW;
        const zy = (this.camera.top - this.camera.bottom) / height * hPx / worldH;
        return Math.min(zx, zy);
    },

    // Centre an economy in the part of the map not covered by the side panel.
    focusIsoView(iso, rightPadPx = 0, minZoom = 1.6, bottomPadPx = 0) {
        const p = this.scenePos(iso);
        if (!p) return;
        const { width } = this.container.getBoundingClientRect();
        const zoom = Math.max(this.camera.zoom, minZoom * this.mobileZoomFactor());
        const unitsPerPx = (this.camera.right - this.camera.left) / zoom / width;
        const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0).setY(0).normalize();
        const off = this.camera.position.clone().sub(this.controls.target);
        // Ground displacement toward the camera moves the economy up the screen (bottom sheet on mobile)
        const toward = off.clone().setY(0).normalize();
        const sinElev = Math.max(0.2, off.clone().normalize().y);
        const target = p.clone()
            .add(right.multiplyScalar(rightPadPx / 2 * unitsPerPx))
            .add(toward.multiplyScalar(bottomPadPx / 2 * unitsPerPx / sinElev));
        this._flyTo(target, target.clone().add(off), zoom, true);
    },

    _flyTo(target, pos, zoom, animate, ms = 900) {
        const c = this.controls, cam = this.camera;
        this._fly?.stop();
        if (this._flatProjection) {
            const dx = wrapX(target.x - c.target.x) + c.target.x - target.x;
            target.x += dx;
            pos.x += dx;
        }
        zoom = THREE.MathUtils.clamp(zoom, c.minZoom, c.maxZoom);
        if (!animate || prefersReducedMotion()) {
            c.target.copy(target); cam.position.copy(pos); cam.zoom = zoom;
            cam.updateProjectionMatrix(); this._clampTarget(); c.update();
            cam.updateMatrixWorld();
            this.invalidate();
            return;
        }
        const t0 = c.target.clone(), p0 = cam.position.clone(), z0 = cam.zoom;
        this._fly = d3.timer((el) => {
            const k = d3.easeCubicInOut(Math.min(1, el / ms));
            c.target.lerpVectors(t0, target, k);
            cam.position.lerpVectors(p0, pos, k);
            cam.zoom = z0 + (zoom - z0) * k;
            cam.updateProjectionMatrix();
            this._clampTarget();
            this.invalidate();
            if (k >= 1) this._fly.stop();
        });
    },

    resize() {
        this.invalidate();
        const { width, height } = this.container.getBoundingClientRect();
        if (!width || !height) return;
        this.renderer.setSize(width, height);
        this.labelRenderer.setSize(width, height);
        const changed = this._syncMapProjection();
        if (changed) this.drawGround();
        this._fitFrustum(width, height);
        for (const a of [...this.arcObjects, ...(this.hoverArcObjects || [])]) for (const l of [...a.lines, ...a.casings]) l.material.resolution.set(width, height);
        for (const ls of Object.values(this._outlines || {})) (ls || []).forEach(l => l.material.resolution.set(width, height));
        for (const line of this._flatBorders || []) line.material.resolution.set(width, height);
    },

    // ── Ground: need choropleth drawn once to a canvas texture ────────
    _buildGround() {
        // UNCTAD's map data: 'economies-color' is the layer to colour (each economy merged with the special areas whose
        // colour-code is its own, e.g. Arunachal Pradesh with India). Areas without a colour-code (Jammu and Kashmir, Abyei,
        // disputed islands) keep a C-code there and are drawn neutral; Aksai Chin is drawn in China's colour, striped.
        this.features = topojson.feature(STATE.topo, STATE.topo.objects['economies-color']).features.map(rewind);
        this.colorCodeOf = Object.fromEntries(STATE.topo.objects.economies.geometries.map(g => [g.properties.code, g.properties['color-code']]));
        this.borders = {
            plain: topojson.feature(STATE.topo, STATE.topo.objects['plain-borders']),
            dashed: topojson.feature(STATE.topo, STATE.topo.objects['dashed-borders']),
            dotted: topojson.feature(STATE.topo, STATE.topo.objects['dotted-borders']),
            dashDotted: topojson.feature(STATE.topo, STATE.topo.objects['dash-dotted-borders']),
        };
        this._groundSets = {};
        this._flatOutlines = new Map();
        this._flatRawProjection = d3.geoEquirectangular().scale(1).translate([0, 0]).rotate([CONFIG.geoLonOffset, 0])
            .clipExtent([[-Math.PI, FLAT_NORTH], [Math.PI, FLAT_SOUTH]]);
        this._syncMapProjection();
        this.drawGround();
    },

    _makeSurface(flat) {
        const halfW = flat ? Math.PI : UX, halfH = flat ? FLAT_HALF_H : UY;
        const width = Math.min(flat ? VIEW3D.textureWidth * 1.5 : VIEW3D.textureWidth, this.renderer.capabilities.maxTextureSize);
        const height = Math.round(width * halfH / halfW);
        const projection = (w, h, real) => {
            if (!flat) return d3.geoEqualEarth().scale(w / (2 * UX)).translate([w / 2, h / 2])
                .rotate(real ? [-CONFIG.geoLonOffset, 0] : [0, 0]);
            const scale = w / (2 * Math.PI);
            return d3.geoEquirectangular().scale(scale).translate([w / 2, -FLAT_NORTH * scale])
                .rotate(real ? [0, 0] : [CONFIG.geoLonOffset, 0]).clipExtent([[0, 0], [w, h]]);
        };

        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
        const geo = new THREE.PlaneGeometry(2 * halfW * S, 2 * halfH * S).rotateX(-Math.PI / 2);
        const mat = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
        const ground = new THREE.Mesh(geo, mat);
        if (flat) ground.position.z = FLAT_Y * S;
        ground.renderOrder = -1;
        const group = new THREE.Group();
        const tiles = this._addWrapped(ground, group);
        this.groundGroup.add(group);

        // Picking texture: one flat colour per country, shared by adjacent tiles.
        const pc = document.createElement('canvas');
        const PW = 2048, PH = Math.round(PW * height / width);
        pc.width = PW; pc.height = PH;
        const pick = { canvas: pc, ctx: pc.getContext('2d', { willReadFrequently: true }), W: PW, H: PH,
            proj: projection(PW, PH, false), projReal: projection(PW, PH, true) };

        if (flat) this._buildFlatBorders(group);
        return { group, active: {
            ground, tiles, pick, tex: { W: width, H: height }, groundCanvas: canvas, groundTexture: texture,
            texProj: projection(width, height, false), texProjReal: projection(width, height, true),
        } };
    },

    _syncMapProjection() {
        const flat = STATE.lens !== 'story';
        if (this._flatProjection === flat || !this._groundSets) return false;
        this._flatProjection = flat;
        this._fly?.stop();
        if (this._activeGround) this._activeGround.group.visible = false;
        const surface = this._groundSets[flat] ||= this._makeSurface(flat);
        this._activeGround = surface;
        surface.group.visible = true;
        Object.assign(this, surface.active);
        this._drawPick();
        this._outline('focus', this.focusIso, 0x004990, 3);
        this._outline('hover', this.hoverIso, 0x004990, 2.2);
        this.container.dataset.projection = flat ? 'cylindrical' : 'equal-earth';
        return true;
    },

    _projectLonLat(lonLat) {
        return this._flatProjection ? flatUnitProj(lonLat) : unitProj(lonLat);
    },

    _tileOffsets() {
        return this._flatProjection ? [0, -WORLD, WORLD] : [0];
    },

    // Adjacent copies share their resources with the central world.
    _addWrapped(object, group) {
        return this._tileOffsets().map(offset => {
            const copy = offset ? object.clone() : object;
            if (offset) copy.userData = object.userData;
            copy.position.x += offset;
            group.add(copy);
            return copy;
        });
    },

    _buildFlatBorders(group) {
        const positions = [];
        for (const line of projectedLines(this.borders.plain, this._flatRawProjection)) {
            for (let i = 1; i < line.length; i++) {
                positions.push(line[i - 1][0], 0.1, line[i - 1][1], line[i][0], 0.1, line[i][1]);
            }
        }
        const geo = new LineSegmentsGeometry().setPositions(positions);
        // The plain layer contains both coastlines and ordinary land boundaries.
        const addStroke = (color, linewidth, opacity, renderOrder) => {
            const material = new LineMaterial({ color: hex(color), linewidth, transparent: true, opacity, depthWrite: false, alphaToCoverage: true });
            material.resolution.set(this.container.clientWidth, this.container.clientHeight);
            const lines = new LineSegments2(geo, material);
            lines.renderOrder = renderOrder;
            return this._addWrapped(lines, group)[0];
        };
        this._flatBorders = [
            addStroke('#8294a5', 1.15, 0.8, 0),
            addStroke(CONFIG.need.border, 0.44, 0.88, 0.1),
        ];
    },

    isoOfFeature(f) {
        const code = String(f.properties.code);
        return /^\d+$/.test(code) ? STATE.m49ToIso[String(+code)] : null;
    },

    needColor: d3.scaleLinear().domain(CONFIG.need.domain).range(CONFIG.need.colors).clamp(true),

    // Ground fill for the active lens: 'need' (cream to brick), 'tariff' (the median-centred tariff scale) or 'plain' (land only, for
    // lenses whose data are circles or arcs). null = no data (hatched).
    groundMode: 'need',
    groundColor(iso) {
        if (this.groundMode === 'plain') return iso ? CONFIG.need.plain : null;
        if (this.groundMode === 'tariff') {
            const t = iso ? STATE.tariffView?.[iso]?.value : null;
            return t != null ? tariffColor(t) : null;
        }
        const need = iso ? STATE.water[iso]?.without : null;
        return need != null ? this.needColor(need) : null;
    },

    setGroundMode(mode, force = false) {
        const changed = this._syncMapProjection();
        if (changed) this._fitFrustum(this.container.clientWidth, this.container.clientHeight);
        if (!changed && mode === this.groundMode && this._groundInStory === (STATE.lens === 'story') && !force) return;
        this.groundMode = mode;
        this.drawGround();
    },

    // 'No data' = light base with grey diagonal hatching, so it can never be read as a low value
    noDataPattern(ctx, scale = 1) {
        const c = document.createElement('canvas');
        const n = Math.round(10 * scale);
        c.width = c.height = n;
        const g = c.getContext('2d');
        g.fillStyle = CONFIG.need.noData; g.fillRect(0, 0, n, n);
        g.strokeStyle = CONFIG.need.noDataLine; g.lineWidth = 1.1 * scale;
        g.beginPath();
        g.moveTo(0, n); g.lineTo(n, 0);
        g.moveTo(-n / 2, n / 2); g.lineTo(n / 2, -n / 2);
        g.moveTo(n / 2, n * 1.5); g.lineTo(n * 1.5, n / 2);
        g.stroke();
        return ctx.createPattern(c, 'repeat');
    },

    drawGround() {
        const { W, H } = this.tex;
        const ctx = this.groundCanvas.getContext('2d');
        const path = d3.geoPath(this.texProj, ctx);
        const story = this._groundInStory = STATE.lens === 'story';
        ctx.clearRect(0, 0, W, H);

        if (story) {
            ctx.beginPath(); path({ type: 'Sphere' });
            ctx.fillStyle = '#ffffff'; ctx.fill();
            ctx.beginPath(); d3.geoPath(this.texProjReal, ctx)(d3.geoGraticule10());
            ctx.strokeStyle = 'rgba(0,73,144,0.07)'; ctx.lineWidth = 2; ctx.stroke();
        }

        const focusRegion = STATE.region !== 'Global' ? STATE.region : null;
        const emph = this.emphasis;
        const hatch = this.noDataPattern(ctx, this._flatProjection ? 1.6 * W / VIEW3D.textureWidth : 1.6);
        for (const f of this.features) {
            const code = String(f.properties.code);
            const special = !/^\d+$/.test(code);
            // a special area takes the colour of the economy its colour-code names; none = neutral (undetermined status)
            const cc = special ? this.colorCodeOf[code] : code;
            const iso = cc ? STATE.m49ToIso[String(+cc)] : null;
            ctx.beginPath(); path(f);
            const faded = (focusRegion && STATE.countries[iso]?.region !== focusRegion) || (emph && !emph.has(iso));
            const data = this.groundColor(iso);
            // emphasis: economies with an estimate but not chosen become plain pale land; 'no data' keeps its hatch
            ctx.fillStyle = !cc ? CONFIG.need.neutral : emph && !emph.has(iso) ? (data ? '#ebe7e3' : hatch) : (data ?? hatch);
            ctx.globalAlpha = emph || !cc ? 1 : faded ? 0.35 : 1;
            ctx.fill();
            if (f.properties.code === 'C00002') {            // Aksai Chin hatch (UN standard)
                ctx.save(); ctx.clip();
                ctx.strokeStyle = 'rgba(110,98,89,0.45)'; ctx.lineWidth = 2;
                const b = path.bounds(f);
                for (let x = b[0][0] - 60; x < b[1][0] + 60; x += 7) {
                    ctx.beginPath(); ctx.moveTo(x, b[0][1]); ctx.lineTo(x + 60, b[1][1]); ctx.stroke();
                }
                ctx.restore();
            }
        }
        ctx.globalAlpha = 1;

        // UN-standard disputed dashes keep the same pattern over solid fills and hatching.
        const strokeLayer = (fc, dash) => {
            ctx.beginPath(); path(fc);
            const scale = this._flatProjection ? W / VIEW3D.textureWidth : 1;
            ctx.setLineDash(dash.map(length => scale * length));
            if (this._flatProjection) {
                ctx.strokeStyle = '#8294a5';
                ctx.lineWidth = 4.2 * scale;
                ctx.stroke();
            }
            ctx.strokeStyle = CONFIG.need.border;
            ctx.lineWidth = (this._flatProjection ? 1.3 : 2.2) * scale;
            ctx.stroke();
        };
        if (!this._flatProjection) strokeLayer(this.borders.plain, []);
        strokeLayer(this.borders.dashed, [9, 6]);
        strokeLayer(this.borders.dotted, [2, 5]);
        strokeLayer(this.borders.dashDotted, [9, 5, 2, 5]);
        ctx.setLineDash([]);

        if (story) {
            ctx.beginPath(); path({ type: 'Sphere' });
            ctx.strokeStyle = 'rgba(0,73,144,0.18)'; ctx.lineWidth = 2.5; ctx.stroke();
        }
        this.groundTexture.needsUpdate = true;
        this.invalidate();
    },

    // Economies drawn in full colour, everything else as pale land (null = the normal need map)
    setEmphasis(isos) {
        const key = isos ? [...isos].sort().join(',') : '';
        if (key === (this._emphKey || '')) return;
        this._emphKey = key;
        this.emphasis = isos ? new Set(isos) : null;
        this.drawGround();
    },

    // Importer circles on or off (the story shows one layer at a time)
    setNodesVisible(on) {
        if (this.nodeGroup.visible === on) return;
        this.nodeGroup.visible = on;
        this.invalidate();
    },

    _drawPick() {
        const { ctx, W, H, proj, projReal } = this.pick;
        const path = d3.geoPath(proj, ctx);
        ctx.clearRect(0, 0, W, H);
        this.pickColors = {};
        let i = 1;
        const put = (iso) => {
            if (!this.pickColors[iso]) this.pickColors[iso] = i++;
            const n = this.pickColors[iso];
            return `rgb(${n & 255},${(n >> 8) & 255},${(n >> 16) & 255})`;
        };
        for (const f of this.features) {
            const iso = this.isoOfFeature(f);       // special areas (C-codes) are not picked: they are no economy's data
            if (!iso) continue;
            ctx.beginPath(); path(f);
            ctx.fillStyle = put(iso); ctx.fill();
        }
        // Small states get a hoverable disc so SIDS remain reachable
        for (const [iso, c] of Object.entries(STATE.countries)) {
            if (!c.coords || !(c.sids || this._isCage(iso))) continue;
            const p = projReal(c.coords);
            if (!p) continue;
            ctx.beginPath(); ctx.arc(p[0], p[1], 5, 0, 2 * Math.PI);
            ctx.fillStyle = put(iso); ctx.fill();
        }
        this.pickLookup = Object.fromEntries(Object.entries(this.pickColors).map(([k, v]) => [v, k]));
    },

    _isCage(iso) {
        const rings = STATE.walls[iso];
        return rings && rings.length === 1 && rings[0].length === 18;   // 9-vertex symbolic ring
    },

    isoAtUV(uv) {
        const { ctx, W, H } = this.pick;
        const x = Math.floor(uv.x * W), y = Math.floor((1 - uv.y) * H);
        if (x < 0 || y < 0 || x >= W || y >= H) return null;
        const d = ctx.getImageData(x, y, 1, 1).data;
        if (d[3] < 255) return null;
        return this.pickLookup[d[0] + (d[1] << 8) + (d[2] << 16)] || null;
    },

    // ── Walls ─────────────────────────────────────────────────────────
    _buildWalls() {
        const isos = Object.keys(STATE.walls);
        this.isoList = isos;
        isos.forEach((iso, i) => { this.isoIndex[iso] = i; });
        const N = isos.length;

        const pos = [], top = [], shade = [], cidx = [];
        const edgePos = [], edgeIdx = [];
        const light = new THREE.Vector2(-0.55, -0.83).normalize();   // from north-west
        this.wallRings = {};
        isos.forEach((iso, ci) => {
            this.wallRings[iso] = [];
            for (const flat of STATE.walls[iso]) {
                const pts = [];
                for (let j = 0; j < flat.length; j += 2) pts.push([flat[j] * S, flat[j + 1] * S]);
                this.wallRings[iso].push(pts);
                for (let j = 0; j < pts.length - 1; j++) {
                    const [x0, z0] = pts[j], [x1, z1] = pts[j + 1];
                    const n = new THREE.Vector2(z1 - z0, -(x1 - x0)).normalize();
                    const sh = 0.78 + 0.22 * Math.abs(n.dot(light));
                    const quad = [[x0, z0, 0], [x1, z1, 0], [x1, z1, 1], [x0, z0, 0], [x1, z1, 1], [x0, z0, 1]];
                    for (const [x, z, t] of quad) { pos.push(x, 0, z); top.push(t); shade.push(sh); cidx.push(ci); }
                    edgePos.push(x0, 0, z0, x1, 0, z1); edgeIdx.push(ci, ci);
                }
            }
        });

        this.valTex = new THREE.DataTexture(new Float32Array(N * 4).fill(-1), N, 1, THREE.RGBAFormat, THREE.FloatType);
        this.valTex.magFilter = this.valTex.minFilter = THREE.NearestFilter;
        for (let i = 0; i < N; i++) this.valTex.image.data[i * 4 + 2] = 0;
        this.valTex.needsUpdate = true;
        this.invalidate();

        const [c0, c1, c2, c3] = CONFIG.tariff.colors.map(hex);
        const [d0, d1, d2, d3] = TARIFF_SCALE.domain;
        const uniforms = {
            uVals: { value: this.valTex }, uN: { value: N }, uT: { value: 1 },
            uCap: { value: CONFIG.tariff.cap }, uHmax: { value: VIEW3D.wallMaxHeight }, uHmin: { value: VIEW3D.wallMinHeight },
            uC0: { value: c0 }, uC1: { value: c1 }, uC2: { value: c2 }, uC3: { value: c3 },
            uD0: { value: d0 }, uD1: { value: d1 }, uD2: { value: d2 }, uD3: { value: d3 },
            uOpBottom: { value: VIEW3D.wallOpacityBottom }, uOpTop: { value: VIEW3D.wallOpacityTop },
            uEdge: { value: 0 },
        };
        this.wallUniforms = uniforms;

        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('aTop', new THREE.Float32BufferAttribute(top, 1));
        g.setAttribute('aShade', new THREE.Float32BufferAttribute(shade, 1));
        g.setAttribute('aCountry', new THREE.Float32BufferAttribute(cidx, 1));
        const wallMat = new THREE.ShaderMaterial({
            uniforms, vertexShader: WALL_VERT, fragmentShader: WALL_FRAG,
            transparent: true, depthWrite: false, side: THREE.DoubleSide,
        });
        this.walls = new THREE.Mesh(g, wallMat);
        this.walls.frustumCulled = false;
        this.walls.renderOrder = 2;
        this.wallGroup.add(this.walls);

        // Crisp top edge (ridge line)
        const eg = new THREE.BufferGeometry();
        eg.setAttribute('position', new THREE.Float32BufferAttribute(edgePos, 3));
        eg.setAttribute('aTop', new THREE.Float32BufferAttribute(new Array(edgeIdx.length).fill(1), 1));
        eg.setAttribute('aShade', new THREE.Float32BufferAttribute(new Array(edgeIdx.length).fill(1), 1));
        eg.setAttribute('aCountry', new THREE.Float32BufferAttribute(edgeIdx, 1));
        const edgeMat = new THREE.ShaderMaterial({
            uniforms: { ...uniforms, uEdge: { value: 1 } }, vertexShader: WALL_VERT, fragmentShader: WALL_FRAG,
            transparent: true, depthWrite: false,
        });
        this.edges = new THREE.LineSegments(eg, edgeMat);
        this.edges.frustumCulled = false;
        this.edges.renderOrder = 3;
        this.wallGroup.add(this.edges);
    },

    wallHeight(v) {
        if (v == null) return 0;
        return VIEW3D.wallMinHeight + Math.min(v, CONFIG.tariff.cap) / CONFIG.tariff.cap * (VIEW3D.wallMaxHeight - VIEW3D.wallMinHeight);
    },

    // values: iso -> tariff % (null/undefined = no data)
    // Re-centre the wall colour ramp on the current median (call after Data.computeTariffView)
    setTariffScale() {
        const u = this.wallUniforms;
        if (!u) return;
        TARIFF_SCALE.domain.forEach((d, i) => { u['uD' + i].value = d; });
        this._rulerKey = '';
        this.invalidate();
    },

    setWallValues(values, animate = true, ms = VIEW3D.transitionMs) {
        const data = this.valTex.image.data;
        const t = this.wallUniforms.uT.value;
        for (let i = 0; i < this.isoList.length; i++) {
            const iso = this.isoList[i];
            // freeze the currently displayed value as the new start value
            const r = data[i * 4], g = data[i * 4 + 1];
            const cur = (r < 0 && g < 0) ? -1 : (r < 0 ? (t > 0.5 ? g : -1) : (g < 0 ? (t < 0.5 ? r : -1) : r + (g - r) * t));
            data[i * 4] = cur;
            const v = values[iso];
            data[i * 4 + 1] = v == null ? -1 : v;
        }
        this.valTex.needsUpdate = true;
        this.invalidate();
        this.wallValues = values;
        if (!animate || prefersReducedMotion()) { this.wallUniforms.uT.value = 1; return; }
        this._animateWalls(ms);
    },

    // The walls come up out of the ground (the reader switches to 3D); their values stay as they are
    riseWalls(ms = 1200) {
        if (prefersReducedMotion()) return;
        const data = this.valTex.image.data;
        for (let i = 0; i < this.isoList.length; i++) data[i * 4] = data[i * 4 + 1] < 0 ? -1 : 0;
        this.valTex.needsUpdate = true;
        this._animateWalls(ms);
    },

    _animateWalls(ms) {
        this.invalidate();
        this.wallUniforms.uT.value = 0;
        if (this._wallAnim) this._wallAnim.stop();
        this._wallAnim = d3.timer((el) => {
            const k = d3.easeCubicOut(Math.min(1, el / ms));
            this.wallUniforms.uT.value = k;
            this.invalidate();
            if (k >= 1) this._wallAnim.stop();
        });
    },

    // 0 normal · 1 hover · 2 focus · 3 dimmed · 4 hidden
    _applyWallStates() {
        const data = this.valTex.image.data;
        const dimOthers = !!this.focusIso;
        const related = this.relatedIsos || new Set();
        for (let i = 0; i < this.isoList.length; i++) {
            const iso = this.isoList[i];
            let s = 0;
            if (dimOthers && iso !== this.focusIso && !related.has(iso)) s = 3;
            // walls of other regions would stand in front of the one in scope: leave them out
            if (STATE.region !== 'Global' && STATE.countries[iso]?.region !== STATE.region) s = 4;
            if (iso === this.focusIso) s = 2;
            if (iso === this.hoverIso) s = 1;
            data[i * 4 + 2] = s;
        }
        this.valTex.needsUpdate = true;
        this.invalidate();
    },

    setHover(iso) {
        if (iso === this.hoverIso) return;
        this.hoverIso = iso;
        this._applyWallStates();
        this._outline('hover', iso, 0x004990, 2.2);
    },

    // Ground-level outline (UNCTAD dark blue) for the hovered / focused economy
    _outline(kind, iso, color, width) {
        this.invalidate();
        this._outlines ||= {};
        const old = this._outlines[kind];
        if (old) disposeMeshes(this.scene, old);
        this._outlines[kind] = null;
        if (!iso) return;
        const rings = this._flatProjection ? this._flatOutline(iso) : this.wallRings[iso];
        if (!rings?.length) return;
        const { width: w, height: h } = this.container.getBoundingClientRect();
        this._outlines[kind] = rings.flatMap(ring => {
            const g = new LineGeometry();
            g.setPositions(ring.flatMap(([x, z]) => [x, 0.15, z]));
            const m = new LineMaterial({ color, linewidth: width });
            m.resolution.set(w, h);
            const l = new Line2(g, m);
            l.renderOrder = 4;
            return this._addWrapped(l, this.scene);
        });
    },

    _flatOutline(iso) {
        if (!this._flatOutlines.has(iso)) {
            const feature = this.features.find(f => this.isoOfFeature(f) === iso);
            this._flatOutlines.set(iso, feature ? projectedLines(feature, this._flatRawProjection) : []);
        }
        return this._flatOutlines.get(iso);
    },

    setFocus(iso, relatedIsos = null) {
        this.focusIso = iso;
        this.relatedIsos = relatedIsos;
        this._applyWallStates();
        this._outline('focus', iso, 0x004990, 3);
        this._buildFocusGuides();
    },

    refreshStates() { this._applyWallStates(); },

    // Dashed contour rings at the guide levels around the focused country
    _buildFocusGuides() {
        this.guideGroup.children.slice().forEach(o => { this.guideGroup.remove(o); o.geometry?.dispose(); });
        this._removeLabels('guide');
        const iso = this.focusIso;
        if (!iso || !this.wallRings[iso] || this.mode === '2d') return;   // no walls, no height guides
        const mat = new THREE.LineDashedMaterial({ color: 0x004990, dashSize: 0.8, gapSize: 0.6, transparent: true, opacity: 0.55 });
        let anchor = null;
        for (const lvl of CONFIG.tariff.guides) {
            const h = this.wallHeight(lvl);
            for (const ring of this.wallRings[iso]) {
                const pts = ring.map(([x, z]) => new THREE.Vector3(x, h, z));
                const g = new THREE.BufferGeometry().setFromPoints(pts);
                const line = new THREE.Line(g, mat);
                line.computeLineDistances();
                this.guideGroup.add(line);
                if (!anchor || ring.length > anchor.len) anchor = { len: ring.length, pt: ring.reduce((a, b) => (b[0] > a[0] ? b : a)) };
            }
        }
        if (anchor) {
            for (const lvl of CONFIG.tariff.guides) {
                this._addLabel('guide', `${lvl}%`, new THREE.Vector3(anchor.pt[0] + 0.8, this.wallHeight(lvl), anchor.pt[1]), 'lbl-guide');
            }
        }
    },

    // Screen-space wall scale: an HTML/SVG ruler whose tick heights follow the
    // current zoom and tilt, so 5 / 10 / 20 % read correctly at any view.
    _buildRuler() {
        this.rulerEl = document.getElementById('wall-scale');
        this._rulerKey = '';
    },

    _updateRuler() {
        if (!this.rulerEl) return;
        this.rulerEl.style.display = this.mode === '2d' ? 'none' : '';
        const t = this.controls.target;
        const a = t.clone().project(this.camera);
        const b = t.clone().setY(this.wallHeight(CONFIG.tariff.cap)).project(this.camera);
        const { height } = this.container.getBoundingClientRect();
        const px = Math.abs(b.y - a.y) / 2 * height;          // pixels for a capped wall
        const key = px.toFixed(1) + '|' + TARIFF_SCALE.mid.toFixed(2);
        if (key === this._rulerKey) return;
        this._rulerKey = key;
        const H = Math.max(px, 4), base = H + 8;
        const y = (v) => base - (this.wallHeight(v) / this.wallHeight(CONFIG.tariff.cap)) * H;
        const ticks = [0, ...CONFIG.tariff.guides];
        const lastY = {};
        const labels = ticks.map(v => {
            const yy = y(v);
            const show = Object.values(lastY).every(p => Math.abs(p - yy) >= 10);
            if (show) lastY[v] = yy;
            return `<line x1="14" x2="22" y1="${yy}" y2="${yy}" stroke="#6e6259"/>` +
                (show ? `<text x="26" y="${yy + 3}">${v === CONFIG.tariff.cap ? v + '%+' : v + '%'}</text>` : '');
        }).join('');
        const grad = CONFIG.tariff.colors.map((c, i) => `<stop offset="${TARIFF_SCALE.domain[i] / CONFIG.tariff.cap}" stop-color="${c}"/>`).join('');
        this.rulerEl.innerHTML = `<div class="ws-title">Wall height</div>
            <svg width="64" height="${base + 4}" aria-hidden="true">
                <defs><linearGradient id="wsg" x1="0" y1="1" x2="0" y2="0">${grad}</linearGradient></defs>
                <rect x="4" y="${base - H}" width="8" height="${H}" fill="url(#wsg)" opacity="0.9"/>
                <line x1="4" x2="12" y1="${base - H}" y2="${base - H}" stroke="${CONFIG.tariff.colors.at(-1)}" stroke-width="1.5"/>
                <line x1="18" x2="18" y1="${y(CONFIG.tariff.cap)}" y2="${base}" stroke="#6e6259"/>
                ${labels}
            </svg>`;
    },

    // ── Labels ────────────────────────────────────────────────────────
    _addLabel(kind, html, position, cls) {
        this.invalidate();
        for (const offset of this._tileOffsets()) {
            const el = document.createElement('div');
            el.className = `map3d-label ${cls || ''}`;
            el.innerHTML = html;
            const o = new CSS2DObject(el);
            o.position.copy(position);
            o.position.x += offset;
            o.userData.kind = kind;
            o.userData.rank = this.labels.length;
            this.scene.add(o);
            this.labels.push(o);
        }
    },

    _removeLabels(kind) {
        this.invalidate();
        this.labels = this.labels.filter(o => {
            if (o.userData.kind !== kind) return true;
            this.scene.remove(o); o.element.remove();
            return false;
        });
    },

    scenePos(iso, y = 0) {
        const c = STATE.countries[iso]?.coords;
        if (!c) return null;
        const p = this._projectLonLat(c);
        return p ? new THREE.Vector3(p[0] * S, y, p[1] * S) : null;
    },

    setWallLabels(isos) {
        this._wallLabelIsos = isos;
        this._removeLabels('wall');
        for (const iso of isos) {
            const v = this.wallValues?.[iso];
            const p = this.scenePos(iso, this.mode === '2d' ? 0.6 : this.wallHeight(v) + 1.2);
            if (!p || v == null) continue;
            const name = STATE.countries[iso]?.short || STATE.countries[iso]?.name || iso;
            this._addLabel('wall', `<span class="lw-name">${name}</span> <b>${fmtPct(v)}</b>`, p, 'lbl-wall');
        }
    },

    // ── Trade arcs + nodes ───────────────────────────────────────────
    _pos(d, end) {
        if (end === 'to' && d.toLonLat) {
            const p = this._projectLonLat(d.toLonLat);
            return p ? new THREE.Vector3(p[0] * S, 0.2, p[1] * S) : null;
        }
        return this.scenePos(end === 'to' ? d.importer : d.exporter, 0.2);
    },

    _clearArcs(list, group) {
        for (const a of list) disposeMeshes(group, [...a.lines, ...a.casings]);
    },

    // A smooth, constant-width route from exporter to importer.
    _buildArc(d, w, order, group, quiet) {
        const A = this._pos(d, 'from'), B = this._pos(d, 'to');
        if (!A || !B) return null;
        if (this._flatProjection) B.x = A.x + wrapX(B.x - A.x);
        const chord = A.distanceTo(B);
        const dir = B.clone().sub(A).normalize();
        const perp = new THREE.Vector3(-dir.z, 0, dir.x);          // clockwise bend (SHC convention)
        const mid = A.clone().add(B).multiplyScalar(0.5)
            .add(perp.multiplyScalar(chord * 0.12))
            .setY(Math.max(4, chord * VIEW3D.arcLift) + VIEW3D.wallMaxHeight * 0.35);
        const curve = new THREE.QuadraticBezierCurve3(A, mid, B);
        const pts = curve.getPoints(64);
        const { width, height } = this.container.getBoundingClientRect();
        const base = hex(CONFIG.routeColor);
        const geo = new LineGeometry();
        geo.setPositions(pts.flatMap(p => [p.x, p.y, p.z]));
        // Tint opaque Line2 strokes rather than letting overlapping joins compound transparency.
        const restTint = quiet ? 0.32 : 0.12;
        const mat = new LineMaterial({ color: base.clone().lerp(WHITE, restTint), linewidth: w, depthWrite: false, transparent: true });
        mat.userData = { base, restTint };
        mat.resolution.set(width, height);
        const line = new Line2(geo, mat);
        line.renderOrder = order + 1;
        line.userData.flow = d;
        const cmat = new LineMaterial({ color: 0xffffff, linewidth: w + (quiet ? 0.5 : 0.9), depthWrite: false, transparent: true });
        cmat.resolution.set(width, height);
        const casing = new Line2(geo.clone(), cmat);
        casing.renderOrder = order;
        const casings = this._addWrapped(casing, group);
        const lines = this._addWrapped(line, group);
        return { lines, casings, curve, flow: d, width: w };
    },

    _drawArcs(flows, group, orderBase = 10) {
        const mval = (d) => d.value;          // arc width = trade value (export price)
        const wScale = d3.scaleSqrt().domain([0, d3.max(flows, mval) || 1]).range([VIEW3D.arcMinWidth, VIEW3D.arcMaxWidth]);
        const focused = group === this.arcGroup && STATE.focusedIso && STATE.lens !== 'story';
        // small first so big arcs sit on top
        return flows.slice().sort((a, b) => mval(a) - mval(b))
            .map((d, i) => this._buildArc(d, wScale(mval(d)), orderBase + 2 * i, group, focused && i < flows.length - 8))
            .filter(Boolean);
    },

    // nodes: [{ iso, size (≥ 0, area-proportional), color }]; sizes are scaled to the largest (radius maxR). uniform = one radius for all.
    setFlows(flows, nodes = [], labelIsos = [], { uniform = false, maxR = VIEW3D.circleMaxRadius } = {}) {
        this.invalidate();
        this._clearArcs(this.arcObjects, this.arcGroup);
        this.arcObjects = this._drawArcs(flows, this.arcGroup);
        this.setHoverArcs([]);
        disposeMeshes(this.nodeGroup, this.nodeGroup.children.slice());

        const minR = STATE.view === '2d' ? VIEW3D.circleMinRadius2d : 0.7;
        const rScale = d3.scaleSqrt().domain([0, d3.max(nodes, n => n.size) || 1]).range([minR, maxR]);
        nodes.slice().sort((a, b) => b.size - a.size).forEach((n, i) => {          // big first, small on top
            const p = this.scenePos(n.iso, 0.25);
            if (!p) return;
            const r = uniform ? VIEW3D.circleUniformRadius : rScale(n.size);
            if (this._flatProjection) {
                const width = (r + 0.45) / 0.43;
                const marker = new THREE.Mesh(new THREE.PlaneGeometry(width, width).rotateX(-Math.PI / 2),
                    new THREE.ShaderMaterial({
                        uniforms: { uFill: { value: hex(n.color) }, uRadius: { value: r / width } },
                        vertexShader: DOT_VERT, fragmentShader: DOT_FRAG, transparent: true, depthWrite: false,
                    }));
                marker.position.copy(p);
                marker.renderOrder = 5 + i * 0.001;
                marker.userData.iso = n.iso;
                const k = this._nodeScale ?? 1;
                marker.scale.set(k, 1, k);
                this._addWrapped(marker, this.nodeGroup);
                return;
            }
            const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 32).rotateX(-Math.PI / 2),
                new THREE.MeshBasicMaterial({ color: hex(n.color), transparent: true, opacity: 0.92, depthWrite: false }));
            disc.position.copy(p);
            disc.renderOrder = 5 + i * 0.001;
            disc.userData.iso = n.iso;
            // white halo + dark hairline so circles read over any ground
            const ring = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.45, 32).rotateX(-Math.PI / 2),
                new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }));
            ring.position.copy(p).setY(0.26);
            ring.renderOrder = 5.5 + i * 0.001;
            const line = new THREE.Mesh(new THREE.RingGeometry(r + 0.45, r + 0.62, 32).rotateX(-Math.PI / 2),
                new THREE.MeshBasicMaterial({ color: 0x4f4740, transparent: true, opacity: 0.8, depthWrite: false }));
            line.position.copy(p).setY(0.27);
            line.renderOrder = 5.6 + i * 0.001;
            const k = this._nodeScale ?? 1;
            for (const m of [disc, ring, line]) { m.scale.set(k, 1, k); this._addWrapped(m, this.nodeGroup); }
        });

        this._removeLabels('node');
        for (const iso of labelIsos) {
            const p = this.scenePos(iso, 0.4);
            if (p) this._addLabel('node', STATE.countries[iso]?.short || STATE.countries[iso]?.name || iso, p, 'lbl-node');
        }
    },

    // Temporary supplier arcs for the hovered economy (not hit-testable)
    setHoverArcs(flows) {
        this.invalidate();
        this.hoverArcGroup ||= (() => { const g = new THREE.Group(); this.scene.add(g); return g; })();
        this._clearArcs(this.hoverArcObjects || [], this.hoverArcGroup);
        this.hoverArcObjects = flows.length ? this._drawArcs(flows, this.hoverArcGroup, 600) : [];
    },

    // Dashed route accents convey direction without redrawing the map.
    _syncArcMotion() {
        let arcs = null;
        if (STATE.tab === 'map' && STATE.lens !== 'story') {
            if (STATE.focusedIso && this.arcObjects.length) arcs = this.arcObjects;
            else if (this.hoverArcObjects?.length && STATE.lens === 'flows') arcs = this.hoverArcObjects;
        }
        const reduced = prefersReducedMotion();
        if (this._animatedArcs === arcs && this._arcMotionReduced === reduced) return false;
        this._animatedArcs = arcs;
        this._arcMotionReduced = reduced;
        for (const route of this._flowPaths ?? []) route.animation?.cancel();
        this.flowMotion.replaceChildren();
        const strongest = arcs?.slice(-6).reverse() ?? [];
        const endpoints = new Map();
        const accent = '#205980';
        this._flowPaths = strongest.flatMap(({ curve, flow, width }, i) => this._tileOffsets().map(offset => {
            const path = document.createElementNS(SVG_NS, 'path');
            path.dataset.exporter = flow.exporter;
            path.dataset.importer = flow.importer;
            path.setAttribute('fill', 'none');
            path.setAttribute('stroke', accent);
            path.setAttribute('stroke-width', String(Math.min(2.4, Math.max(1.4, width * 0.55))));
            path.setAttribute('stroke-linecap', 'round');
            path.setAttribute('stroke-dasharray', '9 10');
            this.flowMotion.appendChild(path);
            for (const [point, iso] of [[curve.v0, flow.exporter], [curve.v2, flow.importer]]) {
                const shifted = point.clone();
                shifted.x += offset;
                endpoints.set(shifted.toArray().map(v => v.toFixed(5)).join(','), { point: shifted, focused: iso === STATE.focusedIso });
            }
            const animation = reduced ? null : path.animate([
                { strokeDashoffset: '0px' },
                { strokeDashoffset: '-19px' },
            ], { duration: 1450, delay: -i * 165, iterations: Infinity });
            return { curve, path, animation, offset };
        }));
        this._flowRings = [...endpoints.values()].map(({ point, focused }) => {
            const circle = document.createElementNS(SVG_NS, 'circle');
            circle.setAttribute('r', focused ? '5.5' : '3.8');
            circle.setAttribute('fill', focused ? accent : '#fff');
            circle.setAttribute('stroke', focused ? '#fff' : accent);
            circle.setAttribute('stroke-width', '1.7');
            this.flowMotion.appendChild(circle);
            return { point, circle };
        });
        return true;
    },

    _projectArcMotion() {
        if (!this._flowPaths.length) return;
        const { width, height } = this.container.getBoundingClientRect();
        const project = (point) => {
            const v = point.clone().project(this.camera);
            return [((v.x + 1) * width / 2).toFixed(2), ((1 - v.y) * height / 2).toFixed(2)];
        };
        for (const { curve, path, offset } of this._flowPaths) {
            const coords = (point) => project(new THREE.Vector3(point.x + offset, point.y, point.z)).join(' ');
            path.setAttribute('d', `M${coords(curve.v0)} Q${coords(curve.v1)} ${coords(curve.v2)}`);
        }
        for (const { point, circle } of this._flowRings) {
            const [x, y] = project(point);
            circle.setAttribute('cx', x);
            circle.setAttribute('cy', y);
        }
    },

    // ── Interaction ──────────────────────────────────────────────────
    _bindPointer() {
        const el = this.labelRenderer.domElement;
        let down = null;
        el.addEventListener('pointermove', (e) => this._onMove(e));
        el.addEventListener('pointerleave', () => { this.setHover(null); this.handlers.onHover?.(null); });
        el.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
        el.addEventListener('pointerup', (e) => {
            if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
            const hit = this._hitTest(e);
            this.handlers.onClick?.(hit, e);
        });
    },

    _hitTest(e) {
        const rect = this.container.getBoundingClientRect();
        this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
        this.raycaster.setFromCamera(this.pointer, this.camera);
        this.raycaster.camera = this.camera;
        const interactiveRoutes = STATE.lens === 'flows' || STATE.lens === 'story';
        const arcs = interactiveRoutes ? this.raycaster.intersectObjects(this.arcObjects.flatMap(a => a.lines), false) : [];
        if (arcs.length) {
            const top = arcs.sort((a, b) => b.object.renderOrder - a.object.renderOrder)[0];
            return { type: 'arc', flow: top.object.userData.flow };
        }
        const nodes = this.raycaster.intersectObjects(this.nodeGroup.children.filter(o => o.userData.iso), false);
        if (nodes.length) return { type: 'country', iso: nodes[0].object.userData.iso };
        const g = this.raycaster.intersectObjects(this.tiles, false);
        if (g.length) {
            const iso = this.isoAtUV(g[0].uv);
            if (iso) return { type: 'country', iso };
        }
        return null;
    },

    _onMove(e) {
        if (this._moveRaf) return;
        this._moveRaf = requestAnimationFrame(() => {
            this._moveRaf = null;
            const hit = this._hitTest(e);
            this.setHover(hit?.type === 'country' ? hit.iso : null);
            const arcHit = hit?.type === 'arc';
            this.invalidate();
            for (const a of this.arcObjects) {
                const on = arcHit && a.flow === hit.flow;
                for (const { material } of a.lines) {
                    const { base, restTint } = material.userData;
                    material.color.copy(base).lerp(WHITE, arcHit ? (on ? 0 : 0.7) : restTint);
                }
            }
            this.labelRenderer.domElement.style.cursor = hit ? 'pointer' : '';
            this.handlers.onHover?.(hit, e);
        });
    },

    // ── Render loop ──────────────────────────────────────────────────
    _tick() {
        if (this.controls.update()) this._dirty = true;          // camera moved (incl. damping)
        // Node discs grow only with √zoom so they stay readable without swamping small countries
        const ns = Math.min(1, 1 / Math.sqrt(this.camera.zoom / VIEW3D.nodeScaleZoom));
        if (ns !== this._nodeScale) {
            this._nodeScale = ns;
            for (const o of this.nodeGroup.children) o.scale.set(ns, 1, ns);
            this._dirty = true;
        }
        const arcMotionChanged = this._syncArcMotion();
        if (!this._dirty) {
            if (arcMotionChanged) this._projectArcMotion();
            return;
        }
        this._dirty = false;
        this.renderer.render(this.scene, this.camera);
        this.labelRenderer.render(this.scene, this.camera);
        this._projectArcMotion();
        this._declutterLabels();
        this._updateRuler();
    },

    // Hide lower-priority labels that overlap (wall labels win over node labels).
    _declutterLabels() {
        const order = { wall: 0, node: 1, guide: 2 };
        const cands = this.labels.filter(o => o.userData.kind in order && o.element.style.display !== 'none')
            .sort((a, b) => order[a.userData.kind] - order[b.userData.kind] || a.userData.rank - b.userData.rank);
        const placed = [];
        for (const o of cands) {
            o.element.style.visibility = 'visible';
            const r = o.element.getBoundingClientRect();
            const hit = placed.some(p => r.left < p.right + 2 && r.right > p.left - 2 && r.top < p.bottom + 1 && r.bottom > p.top - 1);
            if (hit) o.element.style.visibility = 'hidden';
            else placed.push(r);
        }
    },

    // Screen position (px, relative to the container) of an economy's label point
    screenOf(iso) {
        const p = this.scenePos(iso);
        if (!p) return null;
        if (this._flatProjection) p.x = this.controls.target.x + wrapX(p.x - this.controls.target.x);
        const v = p.project(this.camera);
        const { width, height } = this.container.getBoundingClientRect();
        return { x: (v.x + 1) / 2 * width, y: (1 - v.y) / 2 * height };
    },

    // Request a redraw (on-demand rendering)
    invalidate() { this._dirty = true; },

    snapshot() { return this.renderer.domElement.toDataURL('image/png'); },
};
