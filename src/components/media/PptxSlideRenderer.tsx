import React, { useEffect, useRef, useState } from 'react';
import type { PptxSlide } from '../../shared/types';

interface PptxSlideRendererProps {
  slide: PptxSlide;
  widthPt?: number;
  heightPt?: number;
  className?: string;
}

export const PptxSlideRenderer: React.FC<PptxSlideRendererProps> = ({
  slide,
  widthPt = 960,
  heightPt = 540,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateScale = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0) {
        setScale(rect.width / Math.max(1, widthPt));
      }
    };
    updateScale();
    const ro = new ResizeObserver(updateScale);
    ro.observe(el);
    return () => ro.disconnect();
  }, [widthPt]);

  const aspectPct = (heightPt / Math.max(1, widthPt)) * 100;

  return (
    <div
      ref={containerRef}
      className={`relative w-full overflow-hidden select-none ${className}`}
      style={{
        paddingTop: `${aspectPct}%`,
        backgroundColor: slide.backgroundColor || '#0F172A',
        backgroundImage: slide.backgroundGradientCss || undefined,
      }}
    >
      {slide.backgroundImageUrl && (
        <img
          src={slide.backgroundImageUrl}
          alt=""
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover pointer-events-none"
        />
      )}

      <div className="absolute inset-0 overflow-hidden">
        {slide.elements.map((el) => {
          const baseStyle: React.CSSProperties = {
            position: 'absolute',
            left: `${el.xPct}%`,
            top: `${el.yPct}%`,
            width: `${el.wPct}%`,
            height: `${el.hPct}%`,
            transform: el.rotationDeg ? `rotate(${el.rotationDeg}deg)` : undefined,
            transformOrigin: 'center center',
          };

          if (el.kind === 'image' && el.imageUrl) {
            return (
              <div key={el.id} style={baseStyle} className="overflow-hidden">
                <img
                  src={el.imageUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              </div>
            );
          }

          if (el.kind === 'table' && el.tableRows) {
            return (
              <div key={el.id} style={baseStyle} className="overflow-hidden">
                <table className="w-full h-full border-collapse table-fixed">
                  <tbody>
                    {el.tableRows.map((row, rIdx) => (
                      <tr key={rIdx}>
                        {row.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className="border border-slate-400/40 px-2 py-1 align-middle"
                            style={{
                              backgroundColor: cell.fillColor || (rIdx === 0 ? 'rgba(212,168,83,0.18)' : 'transparent'),
                              color: cell.textColor || '#F8FAFC',
                              fontWeight: cell.bold || rIdx === 0 ? 700 : 400,
                              fontSize: `${Math.max(7, Math.round(13 * scale * 1.333))}px`,
                            }}
                          >
                            {cell.text}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }

          const borderRadius =
            el.geom === 'ellipse'
              ? '9999px'
              : el.geom === 'roundRect'
              ? `${Math.max(4, Math.round(10 * scale))}px`
              : undefined;

          const justifyContent =
            el.verticalAlign === 'middle'
              ? 'center'
              : el.verticalAlign === 'bottom'
              ? 'flex-end'
              : 'flex-start';

          return (
            <div
              key={el.id}
              style={{
                ...baseStyle,
                backgroundColor: el.fillColor || undefined,
                backgroundImage: el.gradientCss || undefined,
                borderColor: el.borderColor || undefined,
                borderWidth: el.borderWidthPt ? `${Math.max(1, el.borderWidthPt * scale)}px` : undefined,
                borderStyle: el.borderColor ? 'solid' : undefined,
                borderRadius,
                display: 'flex',
                flexDirection: 'column',
                justifyContent,
                padding: `${Math.max(2, Math.round(6 * scale))}px ${Math.max(3, Math.round(10 * scale))}px`,
                overflow: 'hidden',
              }}
            >
              {(el.paragraphs || []).map((p, pIdx) => {
                const isRtl = p.rtl || p.runs.some((r) => /[\u0600-\u06FF]/.test(r.text));
                return (
                  <p
                    key={pIdx}
                    dir={isRtl ? 'rtl' : 'ltr'}
                    style={{
                      textAlign: p.align,
                      margin: 0,
                      lineHeight: 1.32,
                      marginBottom: `${Math.max(1, Math.round(4 * scale))}px`,
                    }}
                  >
                    {p.bullet && (
                      <span
                        style={{
                          marginInlineEnd: `${Math.max(2, Math.round(6 * scale))}px`,
                          fontSize: `${Math.max(6, Math.round((p.runs[0]?.fontSizePt || 18) * scale * 1.333))}px`,
                          color: p.runs[0]?.color || '#D4A853',
                        }}
                      >
                        •
                      </span>
                    )}
                    {p.runs.map((r, rIdx) => (
                      <span
                        key={rIdx}
                        style={{
                          fontWeight: r.bold ? 700 : 400,
                          fontStyle: r.italic ? 'italic' : 'normal',
                          textDecoration: r.underline ? 'underline' : 'none',
                          color: r.color || '#F8FAFC',
                          fontSize: `${Math.max(5.5, Math.round((r.fontSizePt || 18) * scale * 1.333))}px`,
                          fontFamily: r.fontFamily || undefined,
                        }}
                      >
                        {r.text}
                      </span>
                    ))}
                  </p>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
};
