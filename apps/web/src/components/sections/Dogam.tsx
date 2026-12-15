import { colors } from "@/theme/tokens";
import { ScreenImage } from "@/components/ScreenImage";
import { ExperienceBlock, SectionShell } from "./ExperienceBlock";

/**
 * 플로우 ④ 탐험 — 앱 4번째 탭. 상단 "지도 / 도감" 토글로 두 화면을 오가요.
 *   04 지도: 실제 지도 위 다이빙 명소 핀 (다녀온 곳 = 채워진 핀)
 *   05 도감: 바다 생물 314종 · 명소 스탬프 40곳 · 스티커
 * 화면은 public/screens/ 의 고정 캡처 이미지 (explore-map.png, dogam-grid.png).
 */
export function Dogam() {
  return (
    <SectionShell
      id="dogam"
      background={colors.white}
      label="탐험"
      title={
        <>
          다녀온 바다는 지도에,
          <br />
          만난 친구는 도감에.
        </>
      }
      lead={
        <>
          탐험 탭 위쪽의 지도/도감 토글로 두 화면을 오가요. 다이빙 명소 40곳,
          바다 생물 314종이 기다리고 있어요.
        </>
      }
    >
      <ExperienceBlock
        no="04"
        label="지도"
        title={<>내가 다녀온 바다가 핀으로 남아요</>}
        body={
          <>
            난파선, 수중 조각, 동굴, 블루홀처럼 일부러 찾아가는 명소를 실제 지도 위에 표시해요.
            <br />
            <br />
            로그에 포인트를 적으면 그 명소의 핀이 <strong style={{ color: colors.navy }}>파랗게 채워지고</strong>{" "}
            스탬프가 찍혀요. 다음에 갈 바다를 고를 때도 여기서 둘러봐요.
          </>
        }
        align="left"
        tilt={-1.5}
      >
        <ScreenImage src="/screens/explore-map.png" alt="탐험 탭 지도 화면" />
      </ExperienceBlock>

      <ExperienceBlock
        no="05"
        label="도감"
        title={<>본 친구는 선명하게, 아직 못 본 친구는 흐리게</>}
        body={
          <>
            바다 생물은 상어·가오리·물고기·마크로처럼 분류별로 모여요. 처음 만난 날짜가 카드에 찍히고,
            갓 들어온 친구에겐 NEW가 붙어요.
            <br />
            <br />
            아직 못 본 친구도 이름과 그림은 흐리게 보여서,{" "}
            <strong style={{ color: colors.navy }}>다음 다이빙에서 만나고 싶은 친구</strong>를 미리 찾아볼 수 있어요.
          </>
        }
        align="right"
        tilt={1.5}
      >
        <ScreenImage src="/screens/dogam-grid.png" alt="탐험 탭 도감 화면" />
      </ExperienceBlock>
    </SectionShell>
  );
}
