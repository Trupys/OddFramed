"use client";

import { useState } from "react";
import { Collection } from "@/types";
import { CollectionCard } from "./CollectionCard";
import { CreateCollectionCard } from "./CreateCollectionCard";
import { SortPill } from "@/components/ui/SortPill";

interface CollectionsClientProps {
  initialCollections: Collection[];
}

type CollectionSort = "recency" | "photoCount" | "dataUsage" | "title";
const SORT_OPTIONS: { value: CollectionSort; label: string }[] = [
  { value: "recency", label: "Most Recent" },
  { value: "photoCount", label: "Photo Count" },
  { value: "dataUsage", label: "Data Usage" },
  { value: "title", label: "Name (A-Z)" },
];

export function CollectionsClient({ initialCollections }: CollectionsClientProps) {
  const [sortBy, setSortBy] = useState<CollectionSort>("recency");

  const sortedCollections = [...initialCollections].sort((a, b) => {
    if (sortBy === "photoCount") {
      return (b.photoCount || b.images.length) - (a.photoCount || a.images.length);
    }
    if (sortBy === "dataUsage") {
      return (b.totalBytes || 0) - (a.totalBytes || 0);
    }
    if (sortBy === "title") {
      return a.title.localeCompare(b.title);
    }
    // Default: recency (latest photo added, or when the collection was created)
    const dateA = Date.parse(a.updatedAt || a.createdAt) || 0;
    const dateB = Date.parse(b.updatedAt || b.createdAt) || 0;
    return dateB - dateA;
  });

  return (
    <div>
      {/* Nothing to sort with fewer than two collections. */}
      {sortedCollections.length > 1 && (
        <div className="flex justify-end mb-6 sm:mb-8">
          <SortPill value={sortBy} options={SORT_OPTIONS} onChange={setSortBy} />
        </div>
      )}

      {/* Square cards: 1 column on phones, 2 on small tablets / e-paper, 3 on laptops, 4 on wide screens */}
      <div className="group/list grid grid-cols-1 min-[480px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-x-8 sm:gap-x-12 xl:gap-x-16 gap-y-12 sm:gap-y-16">
        {sortedCollections.map((collection) => (
          <CollectionCard key={collection.id} collection={collection} />
        ))}
        {/* Create New Collection Card placed at the VERY END */}
        <CreateCollectionCard />
      </div>
    </div>
  );
}
