"use client";

import ListeningLibrary from "./listening-library";

export default function ListeningLibraryPanel({ onToast }: { onToast?: (text: string) => void }) {
    return <ListeningLibrary onToast={onToast} />;
}
