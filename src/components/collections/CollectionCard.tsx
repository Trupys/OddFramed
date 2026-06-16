"use client";

import React from "react";
import Link from "next/link";
import { Collection } from "@/types";
import { cn } from "@/lib/utils";

interface CollectionCardProps {
  collection: Collection;
}

export function CollectionCard({ collection }: CollectionCardProps) {
  const previews = collection.images.slice(0, 3);

  return (
    <Link 
      href={`/collections/${collection.slug}`}
      prefetch={true}
      className="group relative flex flex-col space-y-10"
    >
      <div className="relative aspect-[3/4] sm:aspect-auto sm:h-112 w-full perspective-1000">
        {previews.map((img, idx) => (
          <div
            key={img.id}
            className={cn(
              "absolute inset-0 bg-muted transition-all duration-500 ease-out shadow-2xl overflow-hidden rounded-sm border border-white/10",
              "hover:z-50 hover:scale-105",
              idx === 0 && "z-30 group-hover:-translate-y-4 group-hover:rotate-0",
              idx === 1 && "z-20 rotate-[-8deg] translate-x-2 md:translate-x-4 translate-y-1 md:translate-y-2 group-hover:rotate-[-15deg] group-hover:-translate-x-8 md:group-hover:-translate-x-20 group-hover:translate-y-4 md:group-hover:translate-y-6",
              idx === 2 && "z-10 rotate-[8deg] -translate-x-2 md:-translate-x-4 translate-y-2 md:translate-y-4 group-hover:rotate-[15deg] group-hover:translate-x-8 md:group-hover:translate-x-20 group-hover:translate-y-6 md:group-hover:translate-y-10"
            )}
            style={{
              transformOrigin: 'center center',
            }}
          >
            <img
              src={img.src}
              alt={img.title}
              className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-110"
            />
          </div>
        ))}
      </div>

      <div className="pt-8 text-center sm:text-left">
        <h3 className="text-2xl font-bold tracking-tighter text-foreground transition-colors group-hover/list:text-muted-foreground group-hover:!text-foreground">
          {collection.title}
        </h3>
        <p className="text-sm font-medium text-foreground/50 tracking-widest mt-1">
          {collection.images.length} Photographs
        </p>
      </div>
    </Link>
  );
}
