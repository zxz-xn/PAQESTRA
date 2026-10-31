import { DeleteOutlined, HolderOutlined, DownOutlined, UpOutlined } from '@ant-design/icons';
import { Button, Tooltip } from 'antd';
import { useState, type DragEvent } from 'react';
import { useTranslation } from 'react-i18next';

import type { RoutePoints, UnitSystem } from '@shared/types';

import { formatCoordinate, formatDistance } from '@/lib/format';
import { haversineDistance } from '@/lib/geo';

interface RoutePointListProps {
  points: RoutePoints;
  selectedIndex: number | null;
  units: UnitSystem;
  onSelect: (index: number | null) => void;
  onRemove: (index: number) => void;
  onReorder: (from: number, to: number) => void;
  className?: string;
}

export function RoutePointList({
  points,
  selectedIndex,
  units,
  onSelect,
  onRemove,
  onReorder,
  className,
}: RoutePointListProps): JSX.Element {
  const { t } = useTranslation();
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  const handleDragStart = (index: number) => (event: DragEvent<HTMLLIElement>) => {
    setDragIndex(index);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(index));
  };

  const handleDrop = (index: number) => (event: DragEvent<HTMLLIElement>) => {
    event.preventDefault();
    const from = dragIndex ?? Number(event.dataTransfer.getData('text/plain'));
    if (Number.isInteger(from) && from !== index) {
      onReorder(from, index);
    }
    setDragIndex(null);
    setOverIndex(null);
  };

  if (points.length === 0) {
    return (
      <div className={`ps-point-list ps-point-list--empty ${className ?? ''}`}>
        <p className="ps-point-list__empty-title">{t('routes.noPointsTitle')}</p>
        <p className="ps-point-list__empty-hint">{t('routes.noPointsDescription')}</p>
      </div>
    );
  }

  return (
    <ul className={`ps-point-list ${className ?? ''}`} aria-label={t('routes.pointList')}>
      {points.map((point, index) => {
        const previous = index > 0 ? points[index - 1] : null;
        const segmentDistance = previous ? haversineDistance(previous, point) : null;
        const selected = selectedIndex === index;
        return (
          <li
            key={`${index}-${point.lat}-${point.lng}`}
            className={`ps-point${selected ? ' ps-point--selected' : ''}${
              overIndex === index ? ' ps-point--drag-over' : ''
            }`}
            data-testid="route-point-item"
            draggable
            onDragStart={handleDragStart(index)}
            onDragOver={(event) => {
              event.preventDefault();
              setOverIndex(index);
            }}
            onDragLeave={() => setOverIndex((current) => (current === index ? null : current))}
            onDrop={handleDrop(index)}
            onDragEnd={() => {
              setDragIndex(null);
              setOverIndex(null);
            }}
          >
            <span className="ps-point__handle" title={t('routes.dragToReorder')} aria-hidden="true">
              <HolderOutlined />
            </span>
            <button
              type="button"
              className="ps-point__main"
              onClick={() => onSelect(selected ? null : index)}
              aria-current={selected ? 'true' : undefined}
            >
              <span className="ps-point__index">{index + 1}</span>
              <span className="ps-point__coords">
                {formatCoordinate(point.lat)}, {formatCoordinate(point.lng)}
              </span>
              <span className="ps-point__segment">
                {segmentDistance === null
                  ? t('common.none')
                  : formatDistance(segmentDistance, units)}
              </span>
            </button>
            <div className="ps-point__actions">
              <Tooltip title={t('routes.moveUp')}>
                <Button
                  type="text"
                  size="small"
                  aria-label={t('routes.moveUp')}
                  icon={<UpOutlined />}
                  disabled={index === 0}
                  onClick={() => onReorder(index, index - 1)}
                />
              </Tooltip>
              <Tooltip title={t('routes.moveDown')}>
                <Button
                  type="text"
                  size="small"
                  aria-label={t('routes.moveDown')}
                  icon={<DownOutlined />}
                  disabled={index === points.length - 1}
                  onClick={() => onReorder(index, index + 1)}
                />
              </Tooltip>
              <Tooltip title={t('routes.removePoint', { index: index + 1 })}>
                <Button
                  type="text"
                  size="small"
                  danger
                  aria-label={t('routes.removePoint', { index: index + 1 })}
                  icon={<DeleteOutlined />}
                  onClick={() => onRemove(index)}
                />
              </Tooltip>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
