import type { useRouter } from "expo-router";

type Router = ReturnType<typeof useRouter>;

/**
 * Leaves a writing flow (로그 작성·가져오기·그림일기) and lands on the 로그북 tab list.
 * `dismissTo` pops the root stack back to the tabs AND selects the 로그북 tab in one action.
 * (dismissAll alone returned to whichever tab was open before, usually 홈.)
 */
export function goToLogbook(router: Router) {
  router.dismissTo("/log");
}
