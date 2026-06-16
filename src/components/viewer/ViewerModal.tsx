"use client";

import { useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, ChevronLeft, ChevronRight } from "lucide-react";
import { ImageData } from "@/types";

interface ViewerModalProps {
  image: ImageData | null;
  isOpen: boolean;
  onClose: () => void;
  onNext?: () => void;
  onPrev?: () => void;
}

export function ViewerModal({ image, isOpen, onClose, onNext, onPrev }: ViewerModalProps) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isOpen) return;
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight" && onNext) onNext();
      if (e.key === "ArrowLeft" && onPrev) onPrev();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose, onNext, onPrev]);

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "unset";
    }
    return () => {
      document.body.style.overflow = "unset";
    };
  }, [isOpen]);

  if (!image) return null;

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[60] flex flex-col lg:flex-row bg-white/95 backdrop-blur-md"
          onClick={onClose}
        >

          <div className="absolute top-4 right-4 lg:top-8 lg:right-8 z-[60]">
            <button
              onClick={onClose}
              className="p-2 text-black/40 hover:text-black transition-colors bg-white/50 rounded-full lg:bg-transparent"
            >
              <X size={24} strokeWidth={1.5} className="lg:w-8 lg:h-8" />
            </button>
          </div>


          <div className="relative w-full lg:w-[60%] h-[55vh] lg:h-screen flex flex-col items-center justify-center p-2 lg:p-12 bg-black/5">
            

            <div className="absolute inset-y-0 left-2 lg:left-8 z-40 hidden lg:flex items-center">
              <button
                onClick={(e) => { e.stopPropagation(); onPrev?.(); }}
                className="p-2 lg:p-4 text-black/20 hover:text-black transition-colors"
              >
                <ChevronLeft size={36} strokeWidth={1} />
              </button>
            </div>

            <div className="absolute inset-y-0 right-2 lg:right-8 z-40 hidden lg:flex items-center">
              <button
                onClick={(e) => { e.stopPropagation(); onNext?.(); }}
                className="p-2 lg:p-4 text-black/20 hover:text-black transition-colors"
              >
                <ChevronRight size={36} strokeWidth={1} />
              </button>
            </div>

            <motion.div 
              initial={{ scale: 0.98, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.98, opacity: 0, y: -10 }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
              className="relative w-full h-full flex items-center justify-center pointer-events-none"
            >
              <motion.img
                src={image.src}
                alt={image.title}
                className="object-contain max-h-[100%] max-w-[100%] pointer-events-auto shadow-2xl cursor-grab active:cursor-grabbing"
                onClick={(e) => e.stopPropagation()}
                drag="x"
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={0.2}
                onDragEnd={(e, { offset }) => {
                  if (offset.x < -50) onNext?.();
                  else if (offset.x > 50) onPrev?.();
                }}
              />
            </motion.div>
          </div>


          <div 
            className="w-full lg:w-[40%] flex-1 lg:h-screen overflow-hidden bg-white p-4 lg:p-16 flex flex-col justify-center border-t lg:border-t-0 lg:border-l border-border/10"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-4 lg:space-y-8 flex flex-col items-center text-center">
              <div>
                <h2 className="text-xl lg:text-3xl font-serif text-foreground">{image.title || "Untitled"}</h2>
              </div>

              {(image.about || image.description) && (
                <div className="space-y-2 lg:space-y-4">
                  <p className="text-xs lg:text-sm text-foreground/80 leading-relaxed font-light line-clamp-3 lg:line-clamp-none">
                    {image.about || image.description}
                  </p>
                </div>
              )}

              <div className="pt-4 mt-4 lg:pt-8 lg:mt-8 border-t border-border/20 space-y-2 lg:space-y-6 w-full max-w-sm mx-auto">
                <div className="space-y-1 lg:space-y-3 text-xs lg:text-sm">
                  <div className="flex justify-between items-center py-1 lg:py-2 border-b border-border/10">
                    <span className="text-muted-foreground">Camera</span>
                    <span className="font-medium text-foreground text-right">{image.metadata.camera || "Unknown"}</span>
                  </div>
                  
                  {image.metadata.lens && image.metadata.lens.length > 1 && image.metadata.lens !== "Unknown Lens" && (
                    <div className="flex justify-between items-center py-1 lg:py-2 border-b border-border/10">
                      <span className="text-muted-foreground">Lens</span>
                      <span className="font-medium text-foreground text-right max-w-[60%] truncate" title={image.metadata.lens}>{image.metadata.lens}</span>
                    </div>
                  )}

                  <div className="flex justify-between items-center py-1.5 lg:py-2 border-b border-border/10">
                    <span className="text-muted-foreground">Aperture</span>
                    <span className="font-medium text-foreground text-right">ƒ/{image.metadata.aperture}</span>
                  </div>

                  <div className="flex justify-between items-center py-1.5 lg:py-2 border-b border-border/10">
                    <span className="text-muted-foreground">Shutter Speed</span>
                    <span className="font-medium text-foreground text-right">{image.metadata.shutterSpeed}s</span>
                  </div>

                  <div className="flex justify-between items-center py-1.5 lg:py-2 border-b border-border/10">
                    <span className="text-muted-foreground">ISO</span>
                    <span className="font-medium text-foreground text-right">{image.metadata.iso}</span>
                  </div>
                </div>
              </div>

            </div>
          </div>

        </motion.div>
      )}
    </AnimatePresence>
  );
}
