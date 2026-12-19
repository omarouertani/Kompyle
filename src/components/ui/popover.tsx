"use client";

import { Popover } from "@base-ui/react/popover";
import { cn } from "@/lib/utils";

export { Popover };

type Props = Omit<Popover.Popup.Props, "className"> &
  Pick<Popover.Positioner.Props, "side" | "align" | "sideOffset"> & {
    container?: Popover.Portal.Props["container"];
    className?: string;
    ref?: React.Ref<HTMLDivElement>;
  };

export function PopoverContent({ container, side = "bottom", align = "start", sideOffset = 6, className, ...props }: Props) {
  return (
    <Popover.Portal container={container}>
      <Popover.Positioner side={side} align={align} sideOffset={sideOffset} className="z-[110]">
        <Popover.Popup
          className={cn(
            "popover-surface max-h-(--available-height) max-w-(--available-width) origin-(--transform-origin) overflow-y-auto",
            "data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
            className,
          )}
          {...props}
        />
      </Popover.Positioner>
    </Popover.Portal>
  );
}
