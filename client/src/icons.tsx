// Mac-style icon set for the whole project.
//
// Every icon in the app is drawn here as inline SVG in the macOS /
// SF Symbols idiom — monochrome rounded strokes for UI glyphs, and
// the familiar two-tone blue Finder folder for folders — so nothing
// depends on the viewer's emoji or text-symbol fonts, and every
// surface (toolbar, drawer, rows, menus, log, trash, editor) shares
// one visual language.

import type { ReactNode } from "react";

function MacGlyph({
  children,
  size = 21,
  sw = 1.7,
}: {
  children: ReactNode;
  size?: number;
  sw?: number;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={sw}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

function DotsGlyph({ size = 21 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="5" cy="12" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="19" cy="12" r="1.8" />
    </svg>
  );
}

export const MacIcons = {
  // folder with a + badge (SF: folder.badge.plus)
  newFolder: (
    <MacGlyph>
      <path d="M3 7a2 2 0 0 1 2-2h3.8a2 2 0 0 1 1.6.8l1.3 1.6A2 2 0 0 0 13.3 8H19a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
      <path d="M15.8 11.6v4.6M13.5 13.9h4.6" />
    </MacGlyph>
  ),
  // arrow rising out of a tray (SF: square.and.arrow.up)
  upload: (
    <MacGlyph>
      <path d="M12 14.6V4.2" />
      <path d="M7 8.4 12 3.6l5 4.8" />
      <path d="M4.8 13.4v5.1A1.9 1.9 0 0 0 6.7 20.4h10.6a1.9 1.9 0 0 0 1.9-1.9v-5.1" />
    </MacGlyph>
  ),
  // arrow sinking into a tray (SF: square.and.arrow.down)
  save: (
    <MacGlyph>
      <path d="M12 4.2v10.4" />
      <path d="M7 10.4l5 5 5-5" />
      <path d="M4.8 13.4v5.1A1.9 1.9 0 0 0 6.7 20.4h10.6a1.9 1.9 0 0 0 1.9-1.9v-5.1" />
    </MacGlyph>
  ),
  // curved arrow turning back (SF: arrow.uturn.backward)
  undo: (
    <MacGlyph>
      <path d="M8.7 5.7 4.3 10.1l4.4 4.4" />
      <path d="M4.5 10.1h9.9a5.3 5.3 0 0 1 0 10.6h-3.5" />
    </MacGlyph>
  ),
  // trash can (SF: trash)
  trash: (
    <MacGlyph>
      <path d="M4 6.6h16" />
      <path d="M9.6 6.6V5.2A1.7 1.7 0 0 1 11.3 3.5h1.4a1.7 1.7 0 0 1 1.7 1.7v1.4" />
      <path d="M6.3 6.6l.9 11.6a2 2 0 0 0 2 1.9h5.6a2 2 0 0 0 2-1.9l.9-11.6" />
      <path d="M10.1 10.4v5.8M13.9 10.4v5.8" />
    </MacGlyph>
  ),
  // two overlapping pages (SF: doc.on.doc)
  copy: (
    <MacGlyph>
      <path d="M9 5.4A1.6 1.6 0 0 1 10.6 3.8h7.6A1.6 1.6 0 0 1 19.8 5.4v10.2a1.6 1.6 0 0 1-1.6 1.6H15" />
      <rect x="4.2" y="6.8" width="10.8" height="13.4" rx="1.6" />
    </MacGlyph>
  ),
  // scissors (SF: scissors)
  scissors: (
    <MacGlyph>
      <circle cx="6" cy="6.4" r="2.6" />
      <circle cx="6" cy="17.6" r="2.6" />
      <path d="M8.1 8.3 19.6 18.6" />
      <path d="M8.1 15.7 19.6 5.4" />
    </MacGlyph>
  ),
  // clipboard with a page on it (SF: doc.on.clipboard)
  paste: (
    <MacGlyph>
      <path d="M9.2 4.6H7.6A1.9 1.9 0 0 0 5.7 6.5v11.6a1.9 1.9 0 0 0 1.9 1.9h8.8a1.9 1.9 0 0 0 1.9-1.9V6.5a1.9 1.9 0 0 0-1.9-1.9h-1.6" />
      <rect x="9" y="2.9" width="6" height="3.6" rx="1.2" />
      <path d="M9.3 11.4h5.4M9.3 14.9h5.4" />
    </MacGlyph>
  ),
  // arrow pointing into a tray (move into a folder)
  move: (
    <MacGlyph>
      <path d="M3.4 12h10.4" />
      <path d="M10.4 7.8l4.2 4.2-4.2 4.2" />
      <path d="M15.2 4.6h2.9a2 2 0 0 1 2 2v10.8a2 2 0 0 1-2 2H5.9a2 2 0 0 1-2-2V6.6a2 2 0 0 1 2-2h3.1" />
    </MacGlyph>
  ),
  // three horizontal lines (SF: line.3.horizontal) — drawer / menu buttons
  menu: (
    <MacGlyph size={22} sw={1.9}>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </MacGlyph>
  ),
  // horizontal ellipsis (SF: ellipsis) — the "more" button, Mac style
  ellipsis: <DotsGlyph size={22} />,
  // x mark (SF: xmark) — close buttons
  xmark: (
    <MacGlyph size={15} sw={2.1}>
      <path d="M6 6l12 12M18 6L6 18" />
    </MacGlyph>
  ),
  // checkmark (SF: checkmark) — checkboxes, menu checks, saved state
  checkmark: (
    <MacGlyph size={13} sw={2.6}>
      <path d="M4.5 12.8 9.8 18 19.5 6.5" />
    </MacGlyph>
  ),
  checkmarkBig: (
    <MacGlyph size={17} sw={2.2}>
      <path d="M4.5 12.8 9.8 18 19.5 6.5" />
    </MacGlyph>
  ),
  // chevrons (SF: chevron.right / left / up)
  chevronRight: (
    <MacGlyph size={13} sw={2.2}>
      <path d="M9.5 5.5 16 12l-6.5 6.5" />
    </MacGlyph>
  ),
  chevronLeft: (
    <MacGlyph size={13} sw={2.2}>
      <path d="M14.5 5.5 8 12l6.5 6.5" />
    </MacGlyph>
  ),
  chevronUp: (
    <MacGlyph size={13} sw={2.2}>
      <path d="M5.5 14.5 12 8l6.5 6.5" />
    </MacGlyph>
  ),
  // straight up arrow (SF: arrow.up) — "up one level"
  arrowUp: (
    <MacGlyph size={13} sw={2.1}>
      <path d="M12 20V5" />
      <path d="M5.8 10.8 12 4.6l6.2 6.2" />
    </MacGlyph>
  ),
  // pencil (SF: pencil) — rename / edit
  pencil: (
    <MacGlyph size={17}>
      <path d="M16.8 4.4a1.9 1.9 0 0 1 2.7 0l.2.2a1.9 1.9 0 0 1 0 2.7L9.6 17.4 5 18.6l1.2-4.6Z" />
      <path d="M14.6 6.6l2.7 2.7" />
    </MacGlyph>
  ),
  // flame (SF: flame) — permanent purge in the log
  flame: (
    <MacGlyph>
      <path d="M12.6 3.6c.5 2.9-.6 4.7-2 6.2-1.3 1.4-2.6 2.8-2.6 5a4.7 4.7 0 0 0 9.4 0c0-1.5-.6-2.8-1.4-4-.4 1-1.1 1.9-2 2.4.4-3.3-.2-6.9-1.4-9.6Z" />
    </MacGlyph>
  ),
  // globe (SF: globe) — language picker
  globe: (
    <MacGlyph size={20}>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M3.4 12h17.2" />
      <path d="M12 3.4c2.5 2.4 3.8 5.3 3.8 8.6s-1.3 6.2-3.8 8.6c-2.5-2.4-3.8-5.3-3.8-8.6s1.3-6.2 3.8-8.6Z" />
    </MacGlyph>
  ),
  // house (SF: house) — home folder
  house: (
    <MacGlyph size={20}>
      <path d="M4 11.3 12 4l8 7.3" />
      <path d="M6.3 9.8v9.4h11.4V9.8" />
      <path d="M10.2 19.2v-4.7h3.6v4.7" />
    </MacGlyph>
  ),
  houseSmall: (
    <MacGlyph size={14}>
      <path d="M4 11.3 12 4l8 7.3" />
      <path d="M6.3 9.8v9.4h11.4V9.8" />
      <path d="M10.2 19.2v-4.7h3.6v4.7" />
    </MacGlyph>
  ),
  // page with ruled lines (SF: note.text) — operation log
  log: (
    <MacGlyph size={20}>
      <path d="M7 3.8h7.2L19 8.6v10.6a1.6 1.6 0 0 1-1.6 1.6H7A1.6 1.6 0 0 1 5.4 19.2V5.4A1.6 1.6 0 0 1 7 3.8Z" />
      <path d="M14 3.8v5h5" />
      <path d="M8.6 13h6.8M8.6 16.4h6.8" />
    </MacGlyph>
  ),
  // magnifier (SF: magnifyingglass) — search box
  search: (
    <MacGlyph size={17} sw={1.9}>
      <circle cx="11" cy="11" r="6.4" />
      <path d="M15.8 15.8 20.4 20.4" />
    </MacGlyph>
  ),
  // warning triangle (SF: exclamationmark.triangle)
  warning: (
    <MacGlyph size={15} sw={1.9}>
      <path d="M12 4.2 21 19.5H3Z" />
      <path d="M12 10v4.2" />
      <path d="M12 17.2v.1" />
    </MacGlyph>
  ),
  // plain filled dot — log fallback for unknown ops
  dot: (
    <svg
      viewBox="0 0 24 24"
      width={12}
      height={12}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="12" r="5" />
    </svg>
  ),
};

/* ── File-type icons ──
   Folders get the macOS Finder look: a filled two-tone blue folder.
   Files are SF-style stroke glyphs on a page/frame, tinted per kind
   the way Finder tints its generic document icons. */

export type FileIconKind =
  | "folder"
  | "image"
  | "text"
  | "code"
  | "archive"
  | "audio"
  | "video"
  | "pdf"
  | "file";

const FILE_TINTS: Record<Exclude<FileIconKind, "folder">, string> = {
  image: "#7d5ba6",
  text: "#4a7dbb",
  code: "#2e8b6e",
  archive: "#8a6d3b",
  audio: "#c94f7c",
  video: "#5b6abf",
  pdf: "#d2453a",
  file: "#6b7280",
};

function DocPage() {
  return (
    <>
      <path d="M7 3.6h6.8L18.8 8.4v11.4a1.7 1.7 0 0 1-1.7 1.7H7a1.7 1.7 0 0 1-1.7-1.7V5.3A1.7 1.7 0 0 1 7 3.6Z" />
      <path d="M13.6 3.6v5h5" />
    </>
  );
}

export function FileIcon({
  kind,
  size = 24,
}: {
  kind: FileIconKind;
  size?: number;
}) {
  if (kind === "folder") {
    return (
      <svg
        viewBox="0 0 24 24"
        width={size}
        height={size}
        aria-hidden="true"
        focusable="false"
        style={{ display: "block" }}
      >
        <path
          d="M3 6.2A2.2 2.2 0 0 1 5.2 4h4a2.2 2.2 0 0 1 1.7.85L12.6 7a2.2 2.2 0 0 0 1.7.75H19A2.2 2.2 0 0 1 21.2 9.95V18a2.2 2.2 0 0 1-2.2 2.2H5A2.2 2.2 0 0 1 2.8 18V6.2Z"
          fill="#5EACEC"
          transform="translate(0.1 0)"
        />
        <path
          d="M2.4 10.9A1.9 1.9 0 0 1 4.3 9.3h15.4a1.9 1.9 0 0 1 1.9 2.3l-.9 6.3a2.2 2.2 0 0 1-2.2 1.9H5.5a2.2 2.2 0 0 1-2.2-1.9l-.9-6.3a1.9 1.9 0 0 1 0-.7Z"
          fill="#8CC6F5"
        />
      </svg>
    );
  }
  const tint = FILE_TINTS[kind];
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke={tint}
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      style={{ display: "block" }}
    >
      {kind === "image" && (
        <>
          <rect x="3.6" y="5" width="16.8" height="14" rx="2" />
          <circle cx="9.2" cy="9.8" r="1.5" />
          <path d="M4.2 17.4 10 12.2l3.4 3 3.2-3.4 3.2 3.4" />
        </>
      )}
      {kind === "text" && (
        <>
          <DocPage />
          <path d="M8.4 12.6h7.2M8.4 16h7.2" />
        </>
      )}
      {kind === "code" && (
        <>
          <DocPage />
          <path d="M10.3 11.2 7.8 13.7l2.5 2.5M13.7 11.2l2.5 2.5-2.5 2.5" />
        </>
      )}
      {kind === "archive" && (
        <>
          <path d="M3.8 5.2h16.4a.9.9 0 0 1 .9.9V9a.9.9 0 0 1-.9.9H3.8a.9.9 0 0 1-.9-.9V6.1a.9.9 0 0 1 .9-.9Z" />
          <path d="M5.2 9.9v8.4a1.7 1.7 0 0 0 1.7 1.7h10.2a1.7 1.7 0 0 0 1.7-1.7V9.9" />
          <path d="M10 13.4h4" />
        </>
      )}
      {kind === "audio" && (
        <>
          <circle cx="6.6" cy="17.6" r="2.5" />
          <circle cx="17.2" cy="15.6" r="2.5" />
          <path d="M9.1 17.6V7.2l10.6-2v10.4" />
          <path d="M9.1 10.4l10.6-2" />
        </>
      )}
      {kind === "video" && (
        <>
          <rect x="3.6" y="5" width="16.8" height="14" rx="2" />
          <path d="M8 5v14M16 5v14" />
          <path d="M3.6 9.6H8M3.6 14.4H8M16 9.6h4.4M16 14.4h4.4" />
        </>
      )}
      {kind === "pdf" && (
        <>
          <DocPage />
          <text
            x="11.9"
            y="17.4"
            textAnchor="middle"
            fontSize="5.2"
            fontWeight="700"
            fill={tint}
            stroke="none"
            fontFamily="inherit"
          >
            PDF
          </text>
        </>
      )}
      {kind === "file" && <DocPage />}
    </svg>
  );
}
