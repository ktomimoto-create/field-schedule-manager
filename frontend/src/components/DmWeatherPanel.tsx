import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, CloudRain, Crosshair, ExternalLink, Pause, Play, Wind } from 'lucide-react';
import { RAIN_FRAME_LABELS, RAIN_RANGE_MS, RAIN_SCALE, nearestFrame, relativeLabel, type RainFrame, type WeatherState } from '../utils/weather';

// 動態マップの気象防災情報（地図の左下）。雨雲の時刻を 5 時間前〜5 時間後で動かし、発生中の台風へ地図を移せる。
// FE動態（fe-dotai components/map/WeatherPanel.tsx）を移したもの。

interface Props {
  weather: WeatherState;
  /** いま表示している雨雲 */
  frame: RainFrame | null;
  onChangeAt: (at: number) => void;
  onFocusTyphoon: (id: string) => void;
  /** 拡大しすぎると雨雲が消える地図（Google）か */
  zoomNote: boolean;
}

const RANGE_MIN = RAIN_RANGE_MS / 60_000;
const PLAY_MS = 700;

const hm = (ms: number) => new Date(ms).toLocaleTimeString('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit' });

export const DmWeatherPanel: React.FC<Props> = ({ weather, frame, onChangeAt, onFocusTyphoon, zoomNote }) => {
  const [playing, setPlaying] = useState(false);
  const { frames, now, typhoons, error } = weather;

  // 再生: 次の時刻へ進め、最後まで行ったら最初に戻る
  useEffect(() => {
    if (!playing || frames.length === 0) return;
    const id = window.setInterval(() => {
      const i = frame ? frames.findIndex(f => f.at === frame.at) : -1;
      const next = frames[(i + 1) % frames.length];
      if (next) onChangeAt(next.at);
    }, PLAY_MS);
    return () => window.clearInterval(id);
  }, [playing, frames, frame, onChangeAt]);

  const step = (dir: 1 | -1) => {
    if (!frame) return;
    setPlaying(false);
    const i = frames.findIndex(f => f.at === frame.at);
    const next = frames[Math.min(frames.length - 1, Math.max(0, i + dir))];
    if (next) onChangeAt(next.at);
  };
  const offset = frame && now ? Math.round((frame.at - now) / 60_000) : 0;

  return (
    <section className="dm-weather" aria-label="気象防災情報">
      <div className="dm-weather-head">
        <CloudRain size={12} aria-hidden />
        <span className="dm-weather-title">雨雲（mm/h）</span>
        {frame && now != null && (
          <span className="dm-weather-time">
            <span className="dm-num">{hm(frame.at)}</span>
            <span className={`dm-weather-kind is-${frame.kind}`}>{RAIN_FRAME_LABELS[frame.kind]}</span>
            <span className="dm-weather-rel">{relativeLabel(frame.at, now)}</span>
          </span>
        )}
      </div>

      {error && frames.length === 0 ? (
        <span className="dm-weather-note">雨雲を取得できませんでした</span>
      ) : frames.length === 0 || now == null ? (
        <span className="dm-weather-note">雨雲を読み込んでいます</span>
      ) : (
        <>
          <div className="dm-weather-controls">
            <button type="button" className="dm-tool" onClick={() => setPlaying(p => !p)} aria-pressed={playing} title={playing ? '止める' : '5時間前から5時間後までを再生'} aria-label={playing ? '止める' : '再生'}>
              {playing ? <Pause size={16} /> : <Play size={16} />}
            </button>
            <button type="button" className="dm-tool" onClick={() => step(-1)} title="前の時刻" aria-label="前の時刻">
              <ChevronLeft size={16} />
            </button>
            <div className="dm-weather-slider">
              <input
                type="range"
                min={-RANGE_MIN}
                max={RANGE_MIN}
                step={5}
                value={offset}
                onChange={e => {
                  setPlaying(false);
                  const f = nearestFrame(frames, now + Number(e.target.value) * 60_000);
                  if (f) onChangeAt(f.at);
                }}
                aria-label="雨雲の時刻（5時間前〜5時間後）"
              />
              <div className="dm-weather-ticks" aria-hidden>
                <span>5時間前</span>
                <span>いま</span>
                <span>5時間後</span>
              </div>
            </div>
            <button type="button" className="dm-tool" onClick={() => step(1)} title="次の時刻" aria-label="次の時刻">
              <ChevronRight size={16} />
            </button>
            <button
              type="button"
              className="dm-tool dm-weather-now"
              onClick={() => {
                setPlaying(false);
                onChangeAt(now);
              }}
              title="いまの雨雲に戻す"
            >
              いま
            </button>
          </div>
          <div className="dm-weather-scale" aria-hidden>
            {RAIN_SCALE.map(s => (
              <span key={s.from} className="dm-weather-swatch" style={{ background: s.color }} />
            ))}
            {RAIN_SCALE.map(s => (
              <span key={`n${s.from}`} className="dm-weather-num dm-num">
                {s.from}
              </span>
            ))}
          </div>
        </>
      )}

      <div className="dm-weather-typhoons">
        <Wind size={12} aria-hidden />
        {!weather.typhoonsLoaded ? (
          <span className="dm-weather-note">台風の情報を読み込んでいます</span>
        ) : typhoons.length === 0 ? (
          <span className="dm-weather-note">発生中の台風はありません</span>
        ) : (
          typhoons.map(t => (
            <button key={t.id} type="button" className="dm-weather-typhoon" onClick={() => onFocusTyphoon(t.id)} title="地図をこの台風に移す">
              <Crosshair size={12} aria-hidden />
              <span>{t.title}</span>
            </button>
          ))
        )}
      </div>

      <div className="dm-weather-foot">
        <span className="dm-weather-note">
          出典：気象庁ホームページ（雨雲・台風を地図に重ねて表示）{zoomNote && '。拡大しすぎると雨雲は消えます'}
        </span>
        <a href="https://www.jma.go.jp/bosai/warning/" target="_blank" rel="noopener noreferrer" title="気象庁の警報・注意報を開く">
          警報・注意報
          <ExternalLink size={12} aria-hidden />
        </a>
      </div>
    </section>
  );
};
