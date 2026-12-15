"use client";

import type { SVGProps } from "react";

type ThoughtBubbleIconProps = SVGProps<SVGSVGElement> & {
    size?: number;
    filled?: boolean;
};

/** 云朵心声气泡图标：用于用户心声入口、模式横幅与心声气泡装饰 */
export function ThoughtBubbleIcon({
    size = 20,
    filled = false,
    strokeWidth = 1.65,
    ...rest
}: ThoughtBubbleIconProps) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill={filled ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            {...rest}
        >
            <path d="M7.5 16.5h9.2a4.3 4.3 0 0 0 .5-8.57 5.6 5.6 0 0 0-10.72-1.45A3.9 3.9 0 0 0 7.5 16.5Z" />
            <circle cx="6.6" cy="19.4" r="1.35" fill="currentColor" stroke="none" />
            <circle cx="4.1" cy="21.3" r="0.85" fill="currentColor" stroke="none" />
        </svg>
    );
}
