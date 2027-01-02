import React, { useEffect, useRef, useState } from 'react';

export interface NativeDialogProps {
  isOpen: boolean;
  onClose: () => void;
  variant?: 'modal' | 'drawer' | 'top';
  lightDismiss?: boolean;
  preventCancel?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  className?: string;
  children: React.ReactNode;
}

/**
 * Wrapper natif <dialog> conforme aux guides GoogleChrome/modern-web-guidance :
 * - Top-layer natif (showModal) avec focus trap & inert automatiques et restauration du focus
 * - Attribut progressif closedby="any" + repli pointerdown/pointerup (évite fermeture sur drag texte)
 * - Confinement du scroll CSS (overscroll-behavior: contain sur ::backdrop et dialog:modal)
 * - Animations d'entrée/sortie top-layer via @starting-style & allow-discrete
 */
export const NativeDialog: React.FC<NativeDialogProps> = ({
  isOpen,
  onClose,
  variant = 'modal',
  lightDismiss = true,
  preventCancel = false,
  ariaLabel,
  ariaLabelledBy,
  className = '',
  children,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = useRef(false);
  const [rendered, setRendered] = useState(isOpen);

  useEffect(() => {
    if (isOpen) {
      setRendered(true);
    }
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const scheduleUnmount = () => {
      const animations = typeof dialog.getAnimations === 'function' ? dialog.getAnimations() : [];
      if (animations.length === 0) {
        setRendered(false);
      } else {
        Promise.allSettled(animations.map((a) => a.finished)).then(() => {
          if (!dialogRef.current?.open) {
            setRendered(false);
          }
        });
      }
    };

    if (isOpen && rendered) {
      if (!dialog.open && typeof dialog.showModal === 'function') {
        dialog.showModal();
      }
    } else if (!isOpen && dialog.open) {
      dialog.close();
      dialog.returnValue = '';
      scheduleUnmount();
    } else if (!isOpen && !dialog.open && rendered) {
      dialog.returnValue = '';
      scheduleUnmount();
    }
  }, [isOpen, rendered]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !rendered) return;

    const handleCancel = (e: Event) => {
      e.preventDefault();
      if (!preventCancel) {
        onClose();
      }
    };

    const handleClose = () => {
      dialog.returnValue = '';
      if (isOpen && !preventCancel) {
        onClose();
      }
    };

    dialog.addEventListener('cancel', handleCancel);
    dialog.addEventListener('close', handleClose);

    // Fallback léger pour navigateurs sans support natif de `closedby="any"` (ex: Safari)
    let cleanupLightDismiss: (() => void) | undefined;
    if (lightDismiss && !preventCancel && !('closedBy' in HTMLDialogElement.prototype)) {
      const isOutside = (e: PointerEvent) => {
        const rect = dialog.getBoundingClientRect();
        return (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        );
      };

      const onPointerDown = (e: PointerEvent) => {
        pressedOutsideRef.current = isOutside(e);
      };

      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutsideRef.current && isOutside(e)) {
          onClose();
        }
        pressedOutsideRef.current = false;
      };

      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      cleanupLightDismiss = () => {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('cancel', handleCancel);
      dialog.removeEventListener('close', handleClose);
      if (cleanupLightDismiss) cleanupLightDismiss();
    };
  }, [rendered, isOpen, lightDismiss, preventCancel, onClose]);

  if (!rendered && !isOpen) return null;

  const baseClass =
    variant === 'drawer'
      ? 'mwg-drawer'
      : 'mwg-dialog';

  return (
    <dialog
      ref={dialogRef}
      data-placement={variant === 'top' ? 'top' : undefined}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      className={`${baseClass} ${className}`.trim()}
      {...({ closedby: preventCancel ? 'none' : lightDismiss ? 'any' : 'closerequest' } as Record<string, unknown>)}
    >
      {children}
    </dialog>
  );
};
