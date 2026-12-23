import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type ComponentRef, type ReactNode } from "react";
import {
  Keyboard,
  Platform,
  ScrollView,
  TextInput,
  View,
  type KeyboardEvent,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
  type ViewProps,
} from "react-native";

/**
 * 키보드가 입력칸을 가리지 않게 하는 공용 도구 (JS만, 네이티브 모듈 없음).
 *
 * RN 기본 KeyboardAvoidingView는 (1) Android(edge-to-edge)에서 behavior를 안 주면 아무것도 안 하고,
 * (2) onLayout의 부모 기준 y로 키보드와 겹침을 계산해서 헤더·SafeArea 아래에 놓이면 그만큼 덜 올려 주고,
 * (3) 스크롤 화면에서 포커스된 칸까지 스크롤해 주지 않는다. 여기서는 measureInWindow(창 기준 좌표)로
 * 키보드 윗변과 직접 비교한다. 창이 실제로 줄어드는 기기(adjustResize)에서는 겹침이 0이 되어 두 번 올라가지 않는다.
 */

const SHOW_EVENT = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
const HIDE_EVENT = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
/** 입력칸 아래와 키보드 사이에 남길 여백. */
const GAP = 20;

type Measurable = {
  measureInWindow?: (cb: (x: number, y: number, width: number, height: number) => void) => void;
};

function keyboardTopOf(e: KeyboardEvent): number | null {
  const { screenY, height } = e.endCoordinates;
  if (!height) return null;
  // iOS "크로스 페이드 전환 선호" 설정에서는 screenY가 0으로 온다.
  return screenY > 0 ? screenY : null;
}

/** 키보드 윗변(창 기준 y). 키보드가 없으면 null. */
export function useKeyboardTop(): number | null {
  const [top, setTop] = useState<number | null>(() => {
    const m = Keyboard.isVisible() ? Keyboard.metrics() : undefined;
    return m && m.height ? m.screenY : null;
  });
  useEffect(() => {
    const show = Keyboard.addListener(SHOW_EVENT, (e) => setTop(keyboardTopOf(e)));
    const hide = Keyboard.addListener(HIDE_EVENT, () => setTop(null));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return top;
}

/**
 * 스크롤 안 되는 화면용. 키보드가 이 View의 아래쪽을 덮는 만큼 paddingBottom을 줘서
 * 안의 입력칸·버튼을 키보드 위로 올린다 (KeyboardAvoidingView behavior="padding" 대체).
 */
export function KeyboardSafeView({ style, onLayout, children, ...rest }: ViewProps & { children?: ReactNode }) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const kbTop = useKeyboardTop();
  const [pad, setPad] = useState(0);

  const measure = useCallback(() => {
    const node = ref.current as unknown as Measurable | null;
    if (kbTop == null || !node?.measureInWindow) {
      setPad(0);
      return;
    }
    node.measureInWindow((_x, y, _w, h) => {
      const overlap = Math.max(0, Math.round(y + h - kbTop));
      setPad((prev) => (Math.abs(prev - overlap) > 1 ? overlap : prev));
    });
  }, [kbTop]);

  useEffect(() => {
    measure();
  }, [measure]);

  return (
    <View
      ref={ref}
      {...rest}
      onLayout={(e: LayoutChangeEvent) => {
        onLayout?.(e);
        measure();
      }}
      style={[style, pad ? { paddingBottom: pad } : null]}
    >
      {children}
    </View>
  );
}

type ScrollLike = {
  getNativeScrollRef?: () => unknown;
  scrollTo?: (o: { x?: number; y?: number; animated?: boolean }) => void;
  scrollToOffset?: (o: { offset: number; animated?: boolean }) => void;
};

/**
 * ScrollView·FlatList 공용. 키보드가 뜨거나 다른 칸을 누르면, 포커스된 입력칸이 키보드 위에
 * 보이도록 스크롤하고, 맨 아래 칸도 올라올 수 있게 키보드에 가려지는 높이만큼 여백(`spacer`)을 준다.
 *
 * 쓰는 법: `const kb = useKeyboardAwareScroll<FlatList<T>>()` →
 * `<FlatList ref={kb.ref} {...kb.scrollProps} ListFooterComponent={<View style={{ height: kb.spacer }} />} />`
 */
export function useKeyboardAwareScroll<T extends ScrollLike>(options?: { gap?: number }) {
  const gap = options?.gap ?? GAP;
  const ref = useRef<T>(null);
  const offset = useRef(0);
  const kbTop = useKeyboardTop();
  const kbTopRef = useRef(kbTop);
  kbTopRef.current = kbTop;
  const [spacer, setSpacer] = useState(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const host = () => (ref.current?.getNativeScrollRef?.() ?? null) as Measurable | null;

  const scrollBy = (delta: number) => {
    const list = ref.current;
    if (!list || Math.abs(delta) < 1) return;
    const y = Math.max(0, offset.current + delta);
    if (list.scrollTo) list.scrollTo({ y, animated: true });
    else list.scrollToOffset?.({ offset: y, animated: true });
  };

  /** 포커스된 칸이 스크롤 영역 안에서 키보드에 가려졌으면 보이는 곳까지 스크롤. */
  const revealFocused = useCallback(() => {
    const top = kbTopRef.current;
    const box = host();
    const input = TextInput.State.currentlyFocusedInput() as unknown as Measurable | null;
    if (top == null || !box?.measureInWindow || !input?.measureInWindow) return;
    box.measureInWindow((x, y, w, h) => {
      const viewTop = y;
      const viewBottom = Math.min(y + h, top) - gap;
      input.measureInWindow!((ix, iy, iw, ih) => {
        // 이 스크롤 영역 밖(위쪽 헤더의 검색칸, 옆 슬라이드 등)에 있는 칸은 건드리지 않는다.
        if (ih <= 0 || iy + ih <= viewTop || iy >= y + h) return;
        if (ix + iw <= x || ix >= x + w) return;
        if (iy + ih > viewBottom) {
          // 칸 전체가 들어가면 아래 끝을 키보드 위로, 칸이 너무 크면(긴 메모) 윗부분부터 보이게.
          const fitDelta = iy + ih - viewBottom;
          const topDelta = iy - (viewTop + 8);
          scrollBy(Math.min(fitDelta, topDelta));
        } else if (iy < viewTop) {
          scrollBy(iy - (viewTop + 8));
        }
      });
    });
  }, [gap]);

  const clearTimers = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };
  const later = (fn: () => void, ms: number) => {
    timers.current.push(setTimeout(fn, ms));
  };

  // 키보드가 뜨고/바뀌고/내려갈 때: 여백 다시 계산 → (여백이 그려진 뒤) 포커스 칸으로 스크롤.
  // 화면 레이아웃이 키보드 애니메이션과 함께 바뀌는 경우를 위해 한 번 더 확인한다.
  useEffect(() => {
    clearTimers();
    const measureSpacer = () => {
      const box = host();
      if (kbTop == null || !box?.measureInWindow) {
        setSpacer(0);
        return;
      }
      box.measureInWindow((_x, y, _w, h) => {
        const overlap = Math.max(0, Math.round(y + h - kbTop));
        setSpacer((prev) => (Math.abs(prev - overlap) > 1 ? overlap : prev));
      });
    };
    measureSpacer();
    if (kbTop == null) return;
    later(revealFocused, 60);
    later(() => {
      measureSpacer();
      later(revealFocused, 60);
    }, 320);
    return clearTimers;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kbTop, revealFocused]);

  useEffect(() => clearTimers, []);

  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    offset.current = e.nativeEvent.contentOffset.y;
  }, []);

  // 키보드가 떠 있는 채로 다른 칸을 누른 경우 (iOS는 키보드 이벤트가 다시 안 올 수 있음).
  const onTouchEnd = useCallback(() => {
    if (kbTopRef.current == null) return;
    later(revealFocused, 120);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealFocused]);

  return {
    ref,
    spacer,
    revealFocused,
    scrollProps: { onScroll, scrollEventThrottle: 16, onTouchEnd, keyboardShouldPersistTaps: "handled" as const },
  };
}

/**
 * ScrollView 그대로 바꿔 끼우는 버전. 포커스된 입력칸을 키보드 위로 스크롤하고,
 * 바깥에서 KeyboardAvoidingView로 감쌀 필요가 없다.
 */
type ScrollViewRef = ComponentRef<typeof ScrollView>;

export const KeyboardAwareScrollView = forwardRef<ScrollViewRef, ScrollViewProps & { children?: ReactNode; keyboardGap?: number }>(
  function KeyboardAwareScrollView({ children, onScroll, onTouchEnd, keyboardGap, ...rest }, forwarded) {
    const kb = useKeyboardAwareScroll<ScrollViewRef & ScrollLike>({ gap: keyboardGap });
    useImperativeHandle(forwarded, () => kb.ref.current as ScrollViewRef, [kb.ref]);
    return (
      <ScrollView
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        {...rest}
        ref={kb.ref}
        onScroll={(e) => {
          kb.scrollProps.onScroll(e);
          onScroll?.(e);
        }}
        onTouchEnd={(e) => {
          kb.scrollProps.onTouchEnd();
          onTouchEnd?.(e);
        }}
      >
        {children}
        {kb.spacer ? <View style={{ height: kb.spacer }} /> : null}
      </ScrollView>
    );
  },
);
