"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useParams } from "next/navigation";
import Image from "next/image";
import { Collection } from "@/types";
import { cn } from "@/lib/utils";

export function Header() {
  const pathname = usePathname();
  const params = useParams();
  const [collections, setCollections] = useState<Collection[]>([]);
  
  useEffect(() => {
    fetch("/api/gallery")
      .then(res => res.json())
      .then(data => {
        if (data.collections) setCollections(data.collections);
      })
      .catch(() => {});
  }, []);

  const currentCollection = params?.slug 
    ? collections.find(c => c.slug === params.slug)
    : null;

  return (
    <header 
      style={{ 
        borderColor: 'var(--header-border-color, var(--accent))',
        opacity: 'var(--header-border-opacity, 1)' 
      } as any}
      className="sticky h-[9dvh] top-0 left-0 right-0 z-50 w-full border-b bg-background/80 backdrop-blur-md transition-colors duration-500"
    >
      <div className="container mx-auto px-4 lg:px-6 lg:px-8 h-full">
        <div className="flex h-full items-center justify-between relative">
          <div className="flex-1 flex justify-start z-10">
            <Link href="/" className="transition-opacity hover:opacity-80">
              <Image 
                src="/logo.png" 
                alt="OddFramed Logo" 
                width={36} 
                height={36} 
                className="h-8 w-8 object-contain rounded-md"
                priority
              />
            </Link>
          </div>
          
          <Link href={currentCollection ? "/collections" : "/"} className="absolute left-1/2 -translate-x-1/2 z-20 transition-opacity hover:opacity-80">
            <span className="text-xl md:text-2xl font-bold uppercase tracking-tight whitespace-nowrap">
              {currentCollection ? currentCollection.title : "OddFramed"}
            </span>
          </Link>

          <nav className="flex-1 flex justify-end items-center space-x-4 md:space-x-8 text-xs md:text-sm font-medium tracking-widest text-muted-foreground z-10">
            <Link 
              href="/collections" 
              prefetch={true}
              className={cn(
                "transition-colors hover:text-accent",
                pathname === "/collections" && "text-foreground"
              )}
            >
              Collections
            </Link>
          </nav>
        </div>
      </div>
    </header>
  );
}
