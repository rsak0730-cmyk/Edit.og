/**
 * Appearance studio — theme, colours and visibility.
 *
 * Every control writes a real setting, and every setting reaches the page the
 * same frame (see `useAppearance`). The contrast readout is measured, not
 * decorative: it uses the same WCAG formula the test suite pins, so a
 * combination that fails is called out instead of silently shipped.
 */

import { GlassButton } from './GlassButton';
import { THEMES, THEME_ORDER, contrast, resolveAppearance, type ThemeId } from '../lib/appearance';
import { DEFAULT_SETTINGS, type Settings } from '../lib/settings';

export interface AppearanceStudioProps {
  settings: Settings;
  onSettings: (patch: Partial<Settings>) => void;
}

function ColorPick(props: {
  name: string;
  hint: string;
  value: string;
  custom: boolean;
  onPick: (hex: string) => void;
  onReset: () => void;
}): React.JSX.Element {
  return (
    <label className="colorpick">
      <input
        type="color"
        value={props.value}
        aria-label={props.name}
        onChange={(e) => props.onPick(e.target.value.toLowerCase())}
      />
      <span className="colorpick__text">
        <span className="colorpick__name">{props.name}</span>
        <span className="colorpick__value">{props.custom ? props.value.toUpperCase() : `${props.hint} · theme`}</span>
      </span>
      {props.custom && (
        <button type="button" className="colorpick__reset" onClick={props.onReset}>
          Reset
        </button>
      )}
    </label>
  );
}

function Range(props: {
  id: string;
  label: string;
  hint: string;
  min: number;
  max: number;
  step: number;
  value: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}): React.JSX.Element {
  return (
    <div className="studio__row">
      <div>
        <label className="studio__label" htmlFor={props.id}>
          {props.label}
        </label>
        <p className="studio__hint">{props.hint}</p>
      </div>
      <div className="studio__range">
        <input
          id={props.id}
          type="range"
          min={props.min}
          max={props.max}
          step={props.step}
          value={props.value}
          aria-valuetext={props.format(props.value)}
          onChange={(e) => props.onChange(Number(e.target.value))}
        />
        <span className="studio__num">{props.format(props.value)}</span>
      </div>
    </div>
  );
}

export function AppearanceStudio({ settings, onSettings }: AppearanceStudioProps): React.JSX.Element {
  const resolved = resolveAppearance(settings);
  const theme = THEMES[settings.theme];
  const ok = resolved.hintContrast >= 4.5;
  const anyCustom =
    settings.textColor !== null ||
    settings.bgColor !== null ||
    settings.accentColor !== null ||
    settings.textVisibility !== DEFAULT_SETTINGS.textVisibility ||
    settings.glassOpacity !== DEFAULT_SETTINGS.glassOpacity ||
    settings.glassBlur !== DEFAULT_SETTINGS.glassBlur;

  const pickTheme = (id: ThemeId): void =>
    // Switching theme drops custom colours: they were chosen against the old
    // scene, and carrying a dark-theme text colour onto a light one is how
    // unreadable pages happen.
    onSettings({ theme: id, textColor: null, bgColor: null, accentColor: null });

  return (
    <div className="studio">
      <div>
        <p className="setting__label">Theme</p>
        <p className="setting__hint">Each theme restyles every screen, the dock and the background scene.</p>
      </div>

      <div className="studio__themes" role="group" aria-label="Theme">
        {THEME_ORDER.map((id) => (
          <button
            key={id}
            type="button"
            className="themecard"
            aria-pressed={settings.theme === id}
            onClick={() => pickTheme(id)}
          >
            <span className="themecard__swatch" aria-hidden="true">
              {THEMES[id].swatch.map((c) => (
                <i key={c} style={{ background: c }} />
              ))}
            </span>
            <span className="themecard__label">{THEMES[id].label}</span>
            <span className="themecard__blurb">{THEMES[id].blurb}</span>
          </button>
        ))}
      </div>

      <div className="studio__colors">
        <ColorPick
          name="Text colour"
          hint={theme.defaults.text.toUpperCase()}
          value={resolved.text}
          custom={settings.textColor !== null}
          onPick={(hex) => onSettings({ textColor: hex })}
          onReset={() => onSettings({ textColor: null })}
        />
        <ColorPick
          name="Background"
          hint={theme.defaults.bg.toUpperCase()}
          value={resolved.bg}
          custom={settings.bgColor !== null}
          onPick={(hex) => onSettings({ bgColor: hex })}
          onReset={() => onSettings({ bgColor: null })}
        />
        <ColorPick
          name="Accent"
          hint={theme.defaults.accent.toUpperCase()}
          value={resolved.accent}
          custom={settings.accentColor !== null}
          onPick={(hex) => onSettings({ accentColor: hex })}
          onReset={() => onSettings({ accentColor: null })}
        />
      </div>

      <Range
        id="studio-visibility"
        label="Text visibility"
        hint="Fades text toward the background. Full strength is the most readable."
        min={0.5}
        max={1}
        step={0.01}
        value={settings.textVisibility}
        format={(v) => `${Math.round(v * 100)}%`}
        onChange={(v) => onSettings({ textVisibility: v })}
      />
      <Range
        id="studio-glass"
        label="Glass body"
        hint="Low is clear glass; high is milky and easier to read on."
        min={0.3}
        max={1}
        step={0.01}
        value={settings.glassOpacity}
        format={(v) => `${Math.round(v * 100)}%`}
        onChange={(v) => onSettings({ glassOpacity: v })}
      />
      <Range
        id="studio-blur"
        label="Glass softness"
        hint="How much the surfaces blur what is behind them. Ignored when Glass is Lite or Off."
        min={0}
        max={40}
        step={1}
        value={settings.glassBlur}
        format={(v) => `${v}px`}
        onChange={(v) => onSettings({ glassBlur: v })}
      />

      <div className="setting">
        <div className="setting__text">
          <p className="setting__label">Animation style</p>
          <p className="setting__hint">Lively springs, smooth glides, or none. “Reduce motion” below overrides this.</p>
        </div>
        <div className="segmented segmented--sm" role="radiogroup" aria-label="Animation style">
          {(['lively', 'smooth', 'off'] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={settings.fluid === value}
              data-active={settings.fluid === value || undefined}
              onClick={() => onSettings({ fluid: value })}
            >
              {value === 'lively' ? 'Lively' : value === 'smooth' ? 'Smooth' : 'Off'}
            </button>
          ))}
        </div>
      </div>

      <div className="studio__contrast" role="status">
        <div className="studio__sample">
          Sample heading
          <small>Secondary text on your background</small>
        </div>
        <span className="studio__badge" data-ok={ok}>
          {ok ? 'Readable' : 'Low contrast'} · {contrast(resolved.ink[3], resolved.bg).toFixed(1)}:1
        </span>
        {!ok && <span className="studio__hint">Raise text visibility or pick a text colour further from the background.</span>}
      </div>

      {anyCustom && (
        <div className="studio__actions">
          <GlassButton
            onClick={() =>
              onSettings({
                textColor: null,
                bgColor: null,
                accentColor: null,
                textVisibility: DEFAULT_SETTINGS.textVisibility,
                glassOpacity: DEFAULT_SETTINGS.glassOpacity,
                glassBlur: DEFAULT_SETTINGS.glassBlur,
              })
            }
          >
            Reset colours and glass
          </GlassButton>
        </div>
      )}
    </div>
  );
}
