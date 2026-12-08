import React, { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { GENRE_INDEX_MAP, loadGenre, type GenreIndexItem } from "../mobileGenreData";
import { getLineage, type LineageSibling } from "../../data/lineage";
import { GENRE_RELATIONS } from "../../data/relations";
import { TIMELINE_STORIES, type TimelineStory } from "../../data/timeline_stories";
import { useLanguage, type Language, type MessageKey } from "../../i18n/LanguageContext";
import type { Genre, I18nString } from "../../types/genre";
import { genreArtBackground } from "../genreArt";
import { GenreCover } from "../../components/GenreCover";
import { useCoverWarmup } from "../../hooks/useCoverWarmup";
const CJK = /[\u3400-\u9fff]/;
const chineseName = (genre: { aliases?: string[] }): string =>
  (genre.aliases ?? []).find((alias) => CJK.test(alias)) ?? "";
const indexById = (id: string | undefined): GenreIndexItem | undefined =>
  id ? GENRE_INDEX_MAP[id] : undefined;
const GENERIC_RELATION = /links historically back to|在音乐历史渊源上追溯关联至/;
function curatedNote(sibling: LineageSibling): I18nString | null {
  const description = sibling.description;
  if (!description) return null;
  if (GENERIC_RELATION.test(description.en) || GENERIC_RELATION.test(description.zh)) return null;
  return description;
}
function linkSiblingName(
  text: string,
  genre: { name: string; aliases?: string[] }
): { before: string; hit: string; after: string } | null {
  let best: { index: number; length: number } | null = null;
  for (const needle of [genre.name, ...(genre.aliases ?? [])]) {
    if (!needle) continue;
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = CJK.test(needle) ? escaped : `\\b${escaped}\\b`;
    const match = new RegExp(pattern, "i").exec(text);
    if (match && (!best || match.index < best.index)) best = { index: match.index, length: match[0].length };
  }
  if (!best) return null;
  return { before: text.slice(0, best.index), hit: text.slice(best.index, best.index + best.length), after: text.slice(best.index + best.length) };
}
function joinNodes(nodes: React.ReactNode[], language: Language): React.ReactNode {
  if (nodes.length === 0) return null;
  if (nodes.length === 1) return nodes[0];
  const conjunction = language === "zh" ? " 与 " : " and ";
  const separator = language === "zh" ? "、" : ", ";
  return (
    <>
      {nodes.slice(0, -1).map((node, index) => (
        <React.Fragment key={index}>{node} {index < nodes.length - 2 ? separator : conjunction}</React.Fragment>
      ))}
      {nodes[nodes.length - 1]}
    </>
  );
}
function Prose({
  templateKey,
  vars,
  names,
}: { templateKey: MessageKey; vars?: Record<string, string | number>; names: React.ReactNode; }) {
  const { t } = useLanguage();
  const [before, after = ""] = t(templateKey, vars).split("{names}");
  return (
    <>
      {before}
      {names}
      {after}
    </>
  );
}
function GenreLink({
  id,
  onOpen,
  label,
}: { id: string; onOpen: (id: string) => void; label?: string; }) {
  const genre = indexById(id);
  if (!genre) return null;
  return (
    <a
      href={`/m/home?genre=${encodeURIComponent(id)}`}
      data-testid={`mobile-detail-lineage-${id}`}
      onClick={(event) => {
        event.preventDefault();
        onOpen(id);
      }}
      className="m-press inline-block text-[var(--m-ink)] underline decoration-[var(--m-gold)] decoration-1 underline-offset-[3px]"
    >
      {label ?? genre.name}
    </a>
  );
}
export interface MobileGenreDetailScreenProps { genreId?: string; isPlaying: boolean; onBack: () => void; onOpenGenre: (genreId: string) => void; }
export function MobileGenreDetailScreen({
  genreId,
  onBack,
  onOpenGenre,
}: MobileGenreDetailScreenProps) {
  const { t } = useLanguage();
  useCoverWarmup(genreId ? [genreId] : []);
  const [genre, setGenre] = useState<Genre | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "missing">(genreId ? "loading" : "missing");
  useEffect(() => {
    if (!genreId) {
      setGenre(null);
      setStatus("missing");
      return;
    }
    let alive = true;
    setGenre(null);
    setStatus("loading");
    void loadGenre(genreId).then((record) => {
      if (!alive) return;
      setGenre(record);
      setStatus(record ? "ready" : "missing");
    });
    return () => {
      alive = false;
    };
  }, [genreId]);
  if (status === "loading") {
    return (
      <div className="m-rise px-4 pt-2" data-testid="mobile-genre-loading">
        <BackButton onBack={onBack} label={t("mobile_back")} />
        <p className="m-mono -mt-2 text-right text-[9px] text-[var(--m-ink-3)]">{t("mobile_detail_tap_back")}</p>
        <p className="m-mono mt-6 text-center text-[11px] tracking-[0.24em] text-[var(--m-ink-3)]">…</p>
      </div>
    );
  }
  if (!genre) {
    return (
      <div className="m-rise px-4 pt-2" data-testid="mobile-genre-missing">
        <BackButton onBack={onBack} label={t("mobile_back")} />
      <p className="m-mono -mt-2 text-right text-[9px] text-[var(--m-ink-3)]">{t("mobile_detail_tap_back")}</p>
        <p className="mt-4 text-[13px] text-[var(--m-ink-2)]">{t("mobile_detail_missing")}</p>
      </div>
    );
  }
  const story = TIMELINE_STORIES.find((item) => item.genre_ids.includes(genre.id));
  const related = [
    ...new Set(
      GENRE_RELATIONS.filter((relation) => relation.source === genre.id)
        .sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0))
        .map((relation) => relation.target)
    ),
  ]
    .filter((id) => id !== genre.id && indexById(id))
    .slice(0, 8);
  return (
    <article
      className="m-rise px-4 pt-2 pb-2"
      data-testid="mobile-genre-detail"
      data-genre={genre.id}
      onClick={(event) => {
        const target = event.target as HTMLElement;
        if (target.closest("button, a, input")) return;
        onBack();
      }}
    >
      <BackButton onBack={onBack} label={t("mobile_back")} />
      <p className="m-mono -mt-2 text-right text-[9px] text-[var(--m-ink-3)]">{t("mobile_detail_tap_back")}</p>
      <GenreHeader genre={genre} story={story} />
      {/* Lineage first: it is the page's centrepiece and it answers "where does this come from?". */}
      <LineageMovement genre={genre} story={story} onOpen={onOpenGenre} />
      <CharacterMovement genre={genre} />
      <RhythmMovement genre={genre} />
      <SoundMovement genre={genre} />
      <InstrumentationMovement genre={genre} />
      <TipsMovement genre={genre} />
      <TracksMovement genre={genre} />
      <RelatedIndex related={related} onOpenGenre={onOpenGenre} />
    </article>
  );
}
function GenreHeader({ genre, story }: { genre: Genre; story?: TimelineStory }) {
  const chinese = chineseName(genre);
  return (
    <header className="relative -mx-4 mt-2 overflow-hidden" data-testid="mobile-detail-header">
      {/*
       * The bleed. Two layers: the art itself at a large size, then a mask that dissolves it into
       * whatever ground the skin uses. The mask is luminance (black → transparent), so it is not a
       * colour and cannot be wrong on a skin it has never seen.
       */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[220px] opacity-55 [-webkit-mask-image:linear-gradient(to_bottom,transparent,black_15%,transparent_80%)] [mask-image:linear-gradient(to_bottom,transparent,black_15%,transparent_80%)]"
        style={{ background: genreArtBackground(genre), backgroundSize: "220% 220%" }}
      />
      <div className="relative flex items-end gap-4 px-4 pt-5">
        <span aria-hidden="true" data-testid="mobile-detail-art" className="relative h-[112px] w-[112px] flex-none overflow-hidden rounded-2xl ring-1 ring-[var(--m-line-2)]" style={{ background: genreArtBackground(genre) }}>
          <GenreCover genreId={genre.id} eager className="absolute inset-0 h-full w-full object-cover" />
        </span>
        <div className="min-w-0 flex-1 pb-0.5">
          <p className="m-mono text-[9px] uppercase tracking-[0.24em] text-[var(--m-ink-2)]">{genre.category}</p>
          {/* One display moment on the page: everything else is set for reading, not for shouting. */}
          <h1 className="mt-1.5 break-words text-[27px] font-bold leading-[1.02] tracking-[-0.01em]">{genre.name}</h1>
          {chinese && <p className="mt-2 text-[12.5px] text-[var(--m-ink-2)]">{chinese}</p>}
        </div>
      </div>
      <Facts genre={genre} story={story} />
    </header>
  );
}
function Facts({ genre, story }: { genre: Genre; story?: TimelineStory }) {
  const { t, language } = useLanguage();
  const eraLabel = story
    ? language === "zh"
      ? `${story.decade} 年代`
      : story.year
    : genre.origin_decade
      ? language === "zh"
        ? `${genre.origin_decade} 年代`
        : `${genre.origin_decade}s`
      : "";
  const units: Array<[string, string]> = (
    [
      [t("mobile_detail_origin"), [genre.origin_year, genre.origin_place?.[language]].filter(Boolean).join(" · ")],
      [t("mobile_detail_era"), eraLabel],
      [t("mobile_detail_bpm_range"), genre.bpm_range],
      [t("mobile_detail_default_tempo"), genre.default_bpm ? `${genre.default_bpm} BPM` : ""],
      [t("mobile_detail_time_signature"), genre.time_signature],
      [t("mobile_detail_key_scale"), genre.sequencer_pattern?.scale ?? ""],
    ] as Array<[string, string]>
  ).filter(([, value]) => value.trim().length > 0);
  return (
    <div className="relative mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1.5 px-4 pb-4" data-testid="mobile-detail-facts">
      {units.map(([label, value], index) => (
        <span key={label} className="flex items-baseline gap-1.5 whitespace-nowrap">
          <span className="m-mono text-[9px] uppercase tracking-[0.16em] text-[var(--m-ink-3)]">{label}</span>
          <span className="min-w-0 text-[12px] text-[var(--m-ink)]">{value}</span>
          {index < units.length - 1 && (
            <span aria-hidden="true" className="text-[var(--m-gold)]"> · </span>
          )}
        </span>
      ))}
    </div>
  );
}
function BackButton({ onBack, label }: { onBack: () => void; label: string }) {
  return (
    <button type="button" data-testid="mobile-detail-back" onClick={onBack} className="m-press m-mono flex min-h-[46px] items-center gap-1.5 text-[11px] text-[var(--m-ink-2)]">
      <ArrowLeft className="h-4 w-4" />
      {label}
    </button>
  );
}
function Movement({
  title,
  testId,
  children,
}: { title: string; testId: string; children: React.ReactNode; }) {
  return (
    <section className="mt-7 border-t border-[var(--m-line)] pt-5" data-testid={testId}>
      <h2 className="m-mono text-[10px] uppercase tracking-[0.24em] text-[var(--m-ink-3)]">{title}</h2>
      <div className="mt-2.5 space-y-3 break-words text-[13px] leading-[1.9] text-[var(--m-ink-2)]">{children}</div>
    </section>
  );
}
function InlineLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="m-mono text-[10px] uppercase tracking-[0.18em] text-[var(--m-ink-3)]">{children}</span>
  );
}
function LineageMovement({
  genre,
  story,
  onOpen,
}: { genre: Genre; story?: TimelineStory; onOpen: (id: string) => void; }) {
  const { t, language } = useLanguage();
  const lineage = getLineage(genre.id);
  const end = language === "zh" ? "。" : ".";
  const links = (ids: string[]): React.ReactNode =>
    joinNodes(
      ids
        .map((id) => (indexById(id) ? <GenreLink key={id} id={id} onOpen={onOpen} /> : null))
        .filter((node): node is React.ReactElement => node !== null),
      language
    );
  const { ancestors, descendants } = lineage;
  const byType = (type: string) =>
    lineage.related.filter((sibling) => sibling.type === type);
  const relatedGroups: Array<[string, MessageKey, LineageSibling[]]> = [
    ["fusion", "mobile_detail_lineage_fusion", byType("fusion_with")],
    ["influence", "mobile_detail_lineage_influence", byType("influenced_by")],
    ["variant", "mobile_detail_lineage_variant", byType("regional_variant")],
  ];
  const hasRelated = relatedGroups.some(([, , siblings]) => siblings.length > 0);
  const contemporaries = story
    ? story.genre_ids
        .filter((id) => id !== genre.id)
        .map(indexById)
        .filter((item): item is GenreIndexItem => Boolean(item))
    : [];
  const era =
    story && language === "zh" ? `${story.decade} 年代` : (story?.year ?? "");
  if (ancestors.length === 0 && descendants.length === 0 && !hasRelated && contemporaries.length === 0) {
    return null;
  }
  const subtitle = [chineseName(genre), `${genre.default_bpm} BPM`, genre.time_signature]
    .filter(Boolean)
    .join(" · ");
  return (
    <Movement title={t("mobile_detail_lineage")} testId="mobile-detail-lineage">
      <div className="relative" data-testid="mobile-detail-flow">
        {/* The rail. One rule, one accent node: the whole diagram hangs off these two elements. */}
        <span aria-hidden="true" className="absolute bottom-3 left-[7px] top-[7px] w-px bg-[var(--m-line-2)]" />
        {ancestors.length > 0 && (
          <Stage label={t("mobile_detail_flow_from")} testId="mobile-detail-flow-from">
            <p>
              <Prose templateKey="mobile_detail_lineage_from" names={links(ancestors.map((s) => s.id))} />
              {end}
            </p>
            <LineageNotes siblings={ancestors} onOpen={onOpen} />
          </Stage>
        )}
        <div className="relative py-4 pl-6" data-testid="mobile-detail-flow-self">
          <span aria-hidden="true" className="absolute left-0 top-[16px] h-3.5 w-3.5 rotate-45 rounded-[2px] bg-[var(--m-gold)]" />
          <p className="text-[14.5px] font-bold leading-tight text-[var(--m-gold)]">{genre.name}</p>
          {subtitle && (
            <p className="m-mono mt-1 text-[9.5px] uppercase tracking-[0.14em] text-[var(--m-ink-3)]">{subtitle}</p>
          )}
        </div>
        {contemporaries.length > 0 && story && (
          <Stage label={t("mobile_detail_era")} testId="mobile-detail-era" last={descendants.length === 0}>
            <p>
              <Prose templateKey="mobile_detail_era_contemporary" vars={{ era }} names={links(contemporaries.map((item) => item.id))} />
              {end}
            </p>
          </Stage>
        )}
        {descendants.length > 0 && (
          <Stage label={t("mobile_detail_flow_to")} testId="mobile-detail-flow-to" last>
            <p>
              <Prose templateKey="mobile_detail_lineage_led_to_only" names={links(descendants.map((s) => s.id))} />
              {end}
            </p>
            <LineageNotes siblings={descendants} onOpen={onOpen} />
          </Stage>
        )}
      </div>
      {hasRelated && (
        <div className="mt-5 border-l-2 border-[var(--m-gold)] pl-4" data-testid="mobile-detail-flow-related">
          <p className="m-mono text-[9px] uppercase tracking-[0.22em] text-[var(--m-ink-3)]">{t("mobile_detail_flow_related")}</p>
          <div className="mt-2 space-y-3">
            {relatedGroups.map(([key, templateKey, siblings]) =>
              siblings.length === 0 ? null : (
                <div key={key}>
                  <p>
                    <Prose templateKey={templateKey} names={links(siblings.map((s) => s.id))} />
                    {end}
                  </p>
                  <LineageNotes siblings={siblings} onOpen={onOpen} />
                </div>
              )
            )}
          </div>
        </div>
      )}
    </Movement>
  );
}
function Stage({
  label,
  testId,
  last,
  children,
}: { label: string; testId: string; last?: boolean; children: React.ReactNode; }) {
  return (
    <div className={`relative pl-6 ${last ? "pb-1" : "pb-5"}`} data-testid={testId}>
      <span aria-hidden="true" className="absolute left-[3px] top-[3px] h-2 w-2 rounded-full border border-[var(--m-gold)] bg-[var(--m-bg)]" />
      <p className="m-mono text-[9px] uppercase tracking-[0.22em] text-[var(--m-ink-3)]">{label}</p>
      <div className="mt-1.5 space-y-2">{children}</div>
    </div>
  );
}
function LineageNotes({ siblings, onOpen }: { siblings: LineageSibling[]; onOpen: (id: string) => void }) {
  const { language } = useLanguage();
  const notes = siblings.filter((sibling) => curatedNote(sibling) !== null);
  if (notes.length === 0) return null;
  return (
    <ul className="space-y-1.5">
      {notes.map((sibling) => {
        const other = indexById(sibling.id);
        const description = curatedNote(sibling);
        if (!other || !description) return null;
        const text = description[language] ?? description.en;
        const link = linkSiblingName(text, other);
        return (
          <li key={sibling.id} className="relative pl-4 text-[12.5px] leading-[1.75] text-[var(--m-ink-2)]">
            <span aria-hidden="true" className="absolute left-0 top-[0.78em] h-px w-2 bg-[var(--m-line-2)]" />
            {link ? (
              <>
                {link.before}
                <GenreLink id={sibling.id} onOpen={onOpen} label={link.hit} />
                {link.after}
              </>
            ) : (
              text
            )}
          </li>
        );
      })}
    </ul>
  );
}
function CharacterMovement({ genre }: { genre: Genre }) {
  const { t, language } = useLanguage();
  const character = genre.key_characteristics?.[language] ?? "";
  const context = genre.cultural_context?.[language] ?? "";
  if (!character && !context) return null;
  return (
    <Movement title={t("mobile_detail_character_context")} testId="mobile-detail-character">
      {character && <p data-testid="mobile-detail-character-text">{character}</p>}
      {context && (
        <blockquote data-testid="mobile-detail-context" className="border-l-2 border-[var(--m-gold)] pl-4 text-[14px] leading-[1.85] text-[var(--m-ink)]">{context}</blockquote>
      )}
    </Movement>
  );
}
function RhythmMovement({ genre }: { genre: Genre }) {
  const { t, language } = useLanguage();
  const rows: Array<[string, string]> = [
    [t("kick_placement"), genre.drum_pattern?.kick?.[language] ?? ""],
    [t("snare_placement"), genre.drum_pattern?.snare_clap?.[language] ?? ""],
    [t("hihat_pattern"), genre.drum_pattern?.hihats?.[language] ?? ""],
    [t("detail_percussion"), genre.drum_pattern?.percussion?.[language] ?? ""],
    [t("bass_design"), genre.bass_pattern?.[language] ?? ""],
    [t("drum_swing"), genre.drum_pattern?.swing?.[language] ?? ""],
  ].filter(([, value]) => value.trim().length > 0) as Array<[string, string]>;
  const lead = genre.rhythm_features?.[language] ?? "";
  if (!lead && rows.length === 0) return null;
  return (
    <Movement title={t("mobile_detail_rhythm")} testId="mobile-detail-rhythm">
      {lead && <p>{lead}</p>}
      {rows.length > 0 && (
        <dl className="space-y-2">
          {rows.map(([label, value]) => (
            <div key={label} className="border-l-2 border-[var(--m-line-2)] pl-3.5">
              <dt className="m-mono text-[10px] uppercase tracking-[0.18em] text-[var(--m-ink-3)]">{label}</dt>
              <dd className="mt-1 text-[13px] leading-[1.8]">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </Movement>
  );
}
function SoundMovement({ genre }: { genre: Genre }) {
  const { t, language } = useLanguage();
  const design = genre.sound_design?.[language] ?? "";
  const inversions = genre.chord_inversions?.[language] ?? "";
  const chords = genre.common_chords ?? [];
  if (!design && !inversions && chords.length === 0) return null;
  return (
    <Movement title={t("mobile_detail_sound")} testId="mobile-detail-sound">
      {design && <p>{design}</p>}
      {inversions && <p>{inversions}</p>}
      {chords.length > 0 && (
        <p>
          <InlineLabel>{t("mobile_detail_progressions")}</InlineLabel>{" "}
          <span className="m-mono text-[12px] text-[var(--m-ink)]">{chords.join(" · ")}</span>
        </p>
      )}
    </Movement>
  );
}
function InstrumentationMovement({ genre }: { genre: Genre }) {
  const { t } = useLanguage();
  const instruments = genre.instrumentation ?? [];
  const structure = genre.structure ?? [];
  if (instruments.length === 0 && structure.length === 0) return null;
  return (
    <Movement title={t("detail_instruments_structure")} testId="mobile-detail-instruments">
      {instruments.length > 0 && (
        <p>
          <InlineLabel>{t("instrumentation")}</InlineLabel> {instruments.join(" · ")}
        </p>
      )}
      {structure.length > 0 && (
        <p>
          <InlineLabel>{t("structure")}</InlineLabel>{" "}
          <span className="m-mono text-[12px] text-[var(--m-ink)]">{structure.join(" → ")}</span>
        </p>
      )}
    </Movement>
  );
}
function TipsMovement({ genre }: { genre: Genre }) {
  const { t, language } = useLanguage();
  const tips = genre.production_tips?.[language] ?? [];
  if (tips.length === 0) return null;
  return (
    <Movement title={t("detail_pro_tips")} testId="mobile-detail-tips">
      <ul className="space-y-2">
        {tips.map((tip, index) => (
          <li key={index} className="flex gap-2.5">
            <span aria-hidden="true" className="mt-[0.62em] h-1 w-1 flex-none rounded-full bg-[var(--m-gold)]" />
            <span>{tip}</span>
          </li>
        ))}
      </ul>
    </Movement>
  );
}
function TracksMovement({ genre }: { genre: Genre }) {
  const { t, language } = useLanguage();
  const artists = genre.representative_artists ?? [];
  const tracks = genre.representative_tracks ?? [];
  if (artists.length === 0 && tracks.length === 0) return null;
  return (
    <Movement title={t("representative_tracks")} testId="mobile-detail-tracks">
      {artists.length > 0 && (
        <p>
          <InlineLabel>{t("representative_artists")}</InlineLabel>{" "}
          {artists.join(language === "zh" ? "、" : ", ")}
        </p>
      )}
      {tracks.length > 0 && (
        <ol className="space-y-2.5">
          {tracks.map((track, index) => (
            <li key={index} className="flex gap-3">
              <span aria-hidden="true" className="m-mono w-5 flex-none pt-px text-[10px] leading-[1.6] text-[var(--m-gold)]">{String(index + 1).padStart(2, "0")}</span>
              <span className="min-w-0">
                <span className="block break-words text-[13px] leading-snug text-[var(--m-ink)]">{track.title}</span>
                <span className="m-mono mt-0.5 block text-[10px] text-[var(--m-ink-3)]">{track.artist} · {track.year}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </Movement>
  );
}
function RelatedIndex({
  related,
  onOpenGenre,
}: { related: string[]; onOpenGenre: (id: string) => void; }) {
  const { t } = useLanguage();
  if (related.length === 0) return null;
  return (
    <section className="mt-7 border-t border-[var(--m-line)] pt-5" data-testid="mobile-detail-related">
      <h2 className="m-mono text-[10px] uppercase tracking-[0.24em] text-[var(--m-ink-3)]">{t("mobile_detail_related")}</h2>
      <ul className="mt-2">
        {related.map((id) => {
          const item = indexById(id)!;
          return (
            <li key={id} className="border-b border-[var(--m-line)]">
              {/*
               * A plain text row, not a pill: the dot is the only ornament. It stays a real
               * button so it is focusable and its tap target is the full 46px row.
               */}
              <button
                type="button"
                data-testid={`mobile-detail-related-${id}`}
                onClick={() => onOpenGenre(id)}
                className="m-press flex min-h-[46px] w-full items-center gap-2.5 text-left"
              >
                <span aria-hidden="true" className="h-1.5 w-1.5 flex-none rounded-full" style={{ background: genreArtBackground(item) }} />
                <span className="truncate text-[13px] text-[var(--m-ink)]">{item.name}</span>
                <span className="m-mono ml-auto flex-none truncate text-[10px] text-[var(--m-ink-3)]">{chineseName(item)} · {item.default_bpm} BPM </span>
              </button>
            </li>
          );
        })}
      </ul>
      <span aria-hidden="true" className="mx-auto mt-6 block h-px w-10 bg-[var(--m-gold)]" />
    </section>
  );
}
