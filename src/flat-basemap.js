import { geoGraticule10, geoPath, select } from 'd3';
import { CONFIG } from './config.js';

export const MAP_SEA = '#f0f6fb';

// Draw the UN map as vectors, using the land and boundary layers shared with the SHC monitor.
export class FlatBasemap {
    constructor(container, { features, borders, projection, dots, tileOffsets }) {
        const path = geoPath(projection).digits(5);
        this.svg = select(container).insert('svg', ':first-child')
            .attr('class', 'map3d-basemap').attr('aria-hidden', 'true');
        const defs = this.svg.append('defs');
        this.hatch = defs.append('pattern').attr('id', 'map-missing-estimate')
            .attr('patternUnits', 'userSpaceOnUse').attr('viewBox', '0 0 6 6');
        this.hatch.append('rect').attr('width', 6).attr('height', 6).attr('fill', CONFIG.need.noData);
        this.hatch.append('path').attr('d', 'M-3 3L3-3M0 6L6 0M3 9L9 3')
            .attr('stroke', '#b3a79e').attr('stroke-width', 0.65);
        this.specialHatch = this.hatch.clone(true).attr('id', 'map-special-area');
        this.specialHatch.select('rect').remove();
        this.specialHatch.select('path').attr('stroke-opacity', 0.7);
        const world = defs.append('g').attr('id', 'map-world-vector');
        world.append('path').attr('d', path(geoGraticule10())).attr('fill', 'none')
            .attr('stroke', '#e0e5ea').attr('stroke-opacity', 0.72).attr('stroke-width', 0.5)
            .attr('vector-effect', 'non-scaling-stroke');
        this.land = world.append('g').selectAll('path').data(features).join('path')
            .attr('d', path).attr('data-code', f => f.properties.code);
        world.selectAll('.map-special-area').data(features.filter(f => f.properties.code === 'C00002')).join('path')
            .attr('class', 'map-special-area').attr('d', path).attr('fill', 'url(#map-special-area)');
        const boundary = world.append('g').attr('fill', 'none')
            .attr('stroke-linecap', 'round').attr('stroke-linejoin', 'round');
        for (const [key, stroke, width, dash] of [
            ['plain', '#ffffff', 0.65, null],
            ['dashed', '#85776f', 0.75, '4 3'],
            ['dotted', '#85776f', 0.75, '1.5 2.5'],
            ['dashDotted', '#85776f', 0.75, '5 2 1.5 2'],
        ]) {
            boundary.append('path').attr('data-boundary', key).attr('d', path(borders[key]))
                .attr('stroke', stroke).attr('stroke-width', width).attr('stroke-dasharray', dash)
                .attr('vector-effect', 'non-scaling-stroke');
        }
        const markers = world.append('g').attr('class', 'map-island-markers');
        this.markers = markers.selectAll('circle').data(dots).join('circle')
            .attr('data-iso', d => d.iso).attr('cx', d => d.point[0]).attr('cy', d => d.point[1])
            .attr('stroke', '#fff').attr('stroke-width', 1.1).attr('vector-effect', 'non-scaling-stroke');
        this.svg.selectAll('use').data(tileOffsets).join('use')
            .attr('href', '#map-world-vector').attr('x', x => x);
    }

    draw(fillOf, dotColor) {
        const hatch = 'url(#map-missing-estimate)';
        this.land.each(function (feature) {
            const { color, opacity } = fillOf(feature);
            select(this).attr('fill', color ?? hatch).attr('fill-opacity', opacity);
        });
        this.markers.each(function ({ iso }) {
            const color = dotColor(iso);
            select(this).attr('fill', color ?? hatch).attr('stroke', color == null ? '#877f79' : '#fff')
                .attr('display', color === undefined ? 'none' : null);
        });
    }

    frame({ centerX, centerY, halfWidth, halfHeight, width }) {
        if (!width) return;
        this.svg.attr('viewBox', `${centerX - halfWidth} ${centerY - halfHeight} ${2 * halfWidth} ${2 * halfHeight}`);
        const scale = 2 * halfWidth / width;
        this.hatch.attr('width', 8 * scale).attr('height', 8 * scale);
        this.specialHatch.attr('width', 5 * scale).attr('height', 5 * scale);
        this.markers.attr('r', 2.6 * scale);
    }
}
