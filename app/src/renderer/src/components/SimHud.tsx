import {
  PauseOutlined,
  PlayCircleOutlined,
  StepForwardOutlined,
  StopOutlined,
} from '@ant-design/icons';
import { Button, InputNumber, Progress, Slider, Space, Switch, Tooltip, Typography } from 'antd';
import { useTranslation } from 'react-i18next';

import type { SimProgress, SimStatus, UnitSystem } from '@shared/types';

import { formatDistance, formatDuration, formatPercent, formatSpeed } from '@/lib/format';
import {
  MAX_SPEED_MPS,
  MAX_UI_TICK_MS,
  MIN_SPEED_MPS,
  MIN_TICK_MS,
  TICK_STEP_MS,
} from '@/lib/validators';

interface SimHudProps {
  status: SimStatus;
  progress: SimProgress | null;
  units: UnitSystem;
  routeTotalMeters: number;
  speedMps: number;
  tickIntervalMs: number;
  loop: boolean;
  canStart: boolean;
  startHint?: string;
  starting: boolean;
  pausing: boolean;
  resuming: boolean;
  stopping: boolean;
  onSpeedChange: (value: number) => void;
  onTickChange: (value: number) => void;
  onLoopChange: (value: boolean) => void;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
}

export function SimHud({
  status,
  progress,
  units,
  routeTotalMeters,
  speedMps,
  tickIntervalMs,
  loop,
  canStart,
  startHint,
  starting,
  pausing,
  resuming,
  stopping,
  onSpeedChange,
  onTickChange,
  onLoopChange,
  onStart,
  onPause,
  onResume,
  onStop,
}: SimHudProps): JSX.Element {
  const { t } = useTranslation();
  const active =
    status.state === 'running' || status.state === 'paused' || status.state === 'stopping';
  const percent = progress
    ? Math.round(Math.min(1, Math.max(0, progress.progress)) * 1000) / 10
    : 0;
  const travelled = progress?.distance ?? 0;
  const total = progress?.totalDistance ?? routeTotalMeters;
  const remaining = progress?.remaining ?? routeTotalMeters;
  const elapsed = progress?.elapsedMs ?? 0;
  const eta = progress?.etaMs ?? 0;
  const currentSpeed = progress?.speedMps ?? speedMps;
  const loops = progress?.loopsCompleted ?? 0;

  const stateLabel = t(`simState.${status.state}`);

  return (
    <section className="ps-sim-hud" aria-label={t('sim.hud')}>
      <div className="ps-sim-hud__top">
        <div className="ps-sim-hud__controls">
          <div className="ps-sim-hud__field">
            <label className="ps-field-label" htmlFor="sim-speed-input">
              {t('sim.speed')} <span className="ps-field-hint">{t('sim.speedHint')}</span>
            </label>
            <div className="ps-slider-row">
              <Slider
                min={MIN_SPEED_MPS}
                max={MAX_SPEED_MPS}
                step={0.5}
                value={speedMps}
                disabled={active}
                onChange={(value) => onSpeedChange(value)}
                aria-label={t('sim.speed')}
                className="ps-slider-row__slider"
              />
              <InputNumber
                id="sim-speed-input"
                data-testid="sim-speed"
                min={MIN_SPEED_MPS}
                max={MAX_SPEED_MPS}
                step={0.5}
                value={speedMps}
                disabled={active}
                onChange={(value) => {
                  if (typeof value === 'number') onSpeedChange(value);
                }}
                className="ps-slider-row__input"
              />
            </div>
          </div>

          <div className="ps-sim-hud__field">
            <label className="ps-field-label" htmlFor="sim-tick-input">
              {t('sim.tickInterval')} <span className="ps-field-hint">{t('sim.tickHint')}</span>
            </label>
            <div className="ps-slider-row">
              <Slider
                min={MIN_TICK_MS}
                max={MAX_UI_TICK_MS}
                step={TICK_STEP_MS}
                value={Math.min(tickIntervalMs, MAX_UI_TICK_MS)}
                disabled={active}
                onChange={(value) => onTickChange(value)}
                aria-label={t('sim.tickInterval')}
                className="ps-slider-row__slider"
              />
              <InputNumber
                id="sim-tick-input"
                data-testid="sim-tick"
                min={MIN_TICK_MS}
                max={MAX_UI_TICK_MS}
                step={TICK_STEP_MS}
                value={tickIntervalMs}
                disabled={active}
                onChange={(value) => {
                  if (typeof value === 'number') onTickChange(value);
                }}
                className="ps-slider-row__input"
              />
            </div>
          </div>

          <div className="ps-sim-hud__field ps-sim-hud__field--switch">
            <label className="ps-field-label" htmlFor="sim-loop">
              {t('sim.loop')} <span className="ps-field-hint">{t('sim.loopHint')}</span>
            </label>
            <Switch id="sim-loop" checked={loop} disabled={active} onChange={onLoopChange} />
          </div>
        </div>

        <div className="ps-sim-hud__actions">
          <div className="ps-sim-hud__state">
            <span className="ps-field-hint">{t('sim.state')}</span>
            <strong data-testid="sim-state">{stateLabel}</strong>
          </div>
          <Space size={8} wrap>
            {status.state === 'running' ? (
              <>
                <Button
                  icon={<PauseOutlined />}
                  loading={pausing}
                  onClick={onPause}
                  data-testid="sim-pause"
                >
                  {t('sim.pause')}
                </Button>
                <Button
                  danger
                  icon={<StopOutlined />}
                  loading={stopping}
                  onClick={onStop}
                  data-testid="sim-stop"
                >
                  {t('sim.stop')}
                </Button>
              </>
            ) : null}
            {status.state === 'paused' ? (
              <>
                <Button
                  type="primary"
                  icon={<PlayCircleOutlined />}
                  loading={resuming}
                  onClick={onResume}
                  data-testid="sim-resume"
                >
                  {t('sim.resume')}
                </Button>
                <Button
                  danger
                  icon={<StopOutlined />}
                  loading={stopping}
                  onClick={onStop}
                  data-testid="sim-stop"
                >
                  {t('sim.stop')}
                </Button>
              </>
            ) : null}
            {status.state === 'idle' ? (
              <Tooltip title={canStart ? undefined : startHint}>
                <Button
                  type="primary"
                  icon={<StepForwardOutlined />}
                  loading={starting}
                  disabled={!canStart}
                  onClick={onStart}
                  data-testid="sim-start"
                >
                  {starting ? t('sim.starting') : t('sim.start')}
                </Button>
              </Tooltip>
            ) : null}
            {status.state === 'stopping' ? (
              <Button danger icon={<StopOutlined />} loading disabled data-testid="sim-stop">
                {t('sim.stopping')}
              </Button>
            ) : null}
          </Space>
        </div>
      </div>

      <div className="ps-sim-hud__progress">
        <div className="ps-sim-hud__progress-head">
          <span className="ps-field-hint">{t('sim.progress')}</span>
          <span className="ps-sim-hud__percent">{formatPercent(percent / 100)}</span>
        </div>
        <Progress percent={percent} strokeColor="#4F46E5" showInfo={false} />
      </div>

      <dl className="ps-sim-hud__stats">
        <div>
          <dt>{t('sim.travelled')}</dt>
          <dd data-testid="sim-distance">{formatDistance(travelled, units)}</dd>
        </div>
        <div>
          <dt>{t('sim.total')}</dt>
          <dd>{formatDistance(total, units)}</dd>
        </div>
        <div>
          <dt>{t('sim.remaining')}</dt>
          <dd>{formatDistance(remaining, units)}</dd>
        </div>
        <div>
          <dt>{t('sim.eta')}</dt>
          <dd>{formatDuration(eta)}</dd>
        </div>
        <div>
          <dt>{t('sim.elapsed')}</dt>
          <dd>{formatDuration(elapsed)}</dd>
        </div>
        <div>
          <dt>{t('sim.currentSpeed')}</dt>
          <dd>{formatSpeed(currentSpeed, units)}</dd>
        </div>
        <div>
          <dt>{t('sim.loops')}</dt>
          <dd>{loops}</dd>
        </div>
      </dl>

      {status.state === 'idle' ? (
        <Typography.Paragraph type="secondary" className="ps-sim-hud__hint">
          {t('sim.idleHint')} {t('sim.settingsNote')}
        </Typography.Paragraph>
      ) : null}
    </section>
  );
}
