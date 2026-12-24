// frontend/src/components/timeline/TimelineGridLayer.tsx
// 网格层：分区背景、表头结构线、左侧竖排标题、行标签、垂直时间网格。
// 纯静态，不含任何交互与状态；所有坐标取自 constants/timelineLayout，与其它层共用同一基准。
// DOM 顺序即打印层级：本层必须最先渲染，后续曲线与标记才能压在其上。

import {
  AIRWAY_Y,
  AXIS_R_X,
  BIS_Y,
  ETCO2_Y,
  FLUID_ROW_H,
  GRID_W,
  GRID_X,
  INFUSION_ROW_COUNT,
  INFUSION_Y,
  LABEL_FONT_FAMILY,
  LABEL_FONT_SIZE,
  LABEL_FONT_WEIGHT,
  LEFT_COL_W,
  MED_H,
  MED_ROW_COUNT,
  MED_ROW_H,
  MED_Y,
  MON_BLANK_ROW_COUNT,
  MON_BLANK_TOP_Y,
  MON_CHART_TOP_Y,
  MON_H,
  MON_Y,
  OP_H,
  OP_Y,
  OUT_H,
  OUT_ROW_H,
  OUT_Y,
  PEEP_Y,
  REM_Y,
  ROW_TEXT_DY,
  SPO2_Y,
  SUB_ROW_H,
  TIDAL_Y,
  TEMP_Y,
  TRANSFUSION_ROW_COUNT,
  TRANSFUSION_Y,
  TX_H,
  TX_Y,
  VB_W,
} from '../../constants/timelineLayout';
import { fitLabelProps } from '../../utils/timelineGeometry';

export interface TimelineGridLayerProps {
  /** 本页时间列数（= PAGE_MINUTES / STEP_MIN） */
  numCols: number;
  /** SVG 总高，随备注区行数变化 */
  vbHeight: number;
  /** 备注区高度，随备注行数变化 */
  remHeight: number;
  /** 点击出量区行标签：直接跳到录入面板-出入量-对应录入项（出血量/尿量） */
  onOutputLabelClick?: (label: '出血量' | '尿量', clientX: number) => void;
}

export default function TimelineGridLayer({
  numCols,
  vbHeight,
  remHeight,
  onOutputLabelClick,
}: TimelineGridLayerProps) {
  return (
    <>
      {/* 分区背景 */}
      <rect x={0} y={MED_Y} width={VB_W} height={MED_H} fill="#ffffff" />
      <rect x={0} y={OUT_Y} width={VB_W} height={OUT_H} fill="#ffffff" />
      <rect x={0} y={MON_Y} width={VB_W} height={MON_H} fill="#ffffff" />
      <rect x={0} y={TEMP_Y} width={VB_W} height={SUB_ROW_H} fill="#ffffff" />
      <rect x={0} y={SPO2_Y} width={VB_W} height={SUB_ROW_H} fill="#ffffff" />
      <rect x={0} y={ETCO2_Y} width={VB_W} height={SUB_ROW_H} fill="#ffffff" />
      <rect x={0} y={BIS_Y} width={VB_W} height={SUB_ROW_H} fill="#ffffff" />
      <rect x={0} y={TIDAL_Y} width={VB_W} height={SUB_ROW_H} fill="#ffffff" />
      <rect x={0} y={AIRWAY_Y} width={VB_W} height={SUB_ROW_H} fill="#ffffff" />
      <rect x={0} y={PEEP_Y} width={VB_W} height={SUB_ROW_H} fill="#ffffff" />
      <rect x={0} y={MON_BLANK_TOP_Y} width={VB_W} height={SUB_ROW_H * MON_BLANK_ROW_COUNT} fill="#ffffff" />
      <rect x={0} y={OP_Y} width={VB_W} height={OP_H} fill="#ffffff" />
      <rect x={0} y={TX_Y} width={VB_W} height={TX_H} fill="#ffffff" />
      <rect x={0} y={REM_Y} width={VB_W} height={remHeight} fill="#ffffff" />

      {/* 竖向分界线：按区域分段绘制，去掉三处多余竖线
          - 监测标签列右侧（AXIS_L_X）：不画
          - 操作标记 / 治疗序号两行（OP_Y~REM_Y）：LEFT_COL_W 不画，GRID_X 竖线贯通至 REM_Y
          - 备注区（REM_Y~VB_H）：GRID_X 不画
          其余表头结构线保留 */}
      <line x1={LEFT_COL_W} y1={0} x2={LEFT_COL_W} y2={OP_Y} stroke="#1e293b" strokeWidth="1.2" />
      <line x1={LEFT_COL_W} y1={REM_Y} x2={LEFT_COL_W} y2={vbHeight} stroke="#1e293b" strokeWidth="1.2" />
      <line x1={GRID_X} y1={0} x2={GRID_X} y2={REM_Y} stroke="#1e293b" strokeWidth="1.2" />
      {/* 右侧外框由容器 border 提供，SVG 内不再画重复的竖线 */}

      {/* 左侧竖排标题 */}
      {['用', '药', '及', '输', '液', '情', '况'].map((ch, i) => (
        <text
          key={`med-lbl-${i}`}
          x={LEFT_COL_W / 2}
          y={(MED_H - 6 * 24) / 2 + 4 + i * 24}
          textAnchor="middle"
          fontSize="12.5"
          fill="#0f172a"
        >
          {ch}
        </text>
      ))}

      <line x1={LEFT_COL_W} y1={INFUSION_Y} x2={AXIS_R_X} y2={INFUSION_Y} stroke="#475569" strokeWidth="0.6" strokeDasharray="4 3" />
      <line x1={LEFT_COL_W} y1={TRANSFUSION_Y} x2={AXIS_R_X} y2={TRANSFUSION_Y} stroke="#475569" strokeWidth="0.6" strokeDasharray="4 3" />
      <line x1={0} y1={OUT_Y} x2={AXIS_R_X} y2={OUT_Y} stroke="#1e293b" strokeWidth="1.1" />
      {/* 出量区：左列合并为一格「出量」（竖排），去掉中间横线；出血量/尿量文字移到后方对应行的起点 */}
      {['出', '量'].map((ch, i) => (
        <text
          key={`out-lbl-${i}`}
          x={LEFT_COL_W / 2}
          y={OUT_Y + OUT_H / 2 - 5 + i * 13}
          textAnchor="middle"
          fontSize="10.5"
          fontWeight="600"
          fill="#0f172a"
        >
          {ch}
        </text>
      ))}
      {/* 行间横线只画后方内容区，左列格子内不画 */}
      <line x1={LEFT_COL_W} y1={OUT_Y + OUT_ROW_H} x2={AXIS_R_X} y2={OUT_Y + OUT_ROW_H} stroke="#475569" strokeWidth="0.6" strokeDasharray="4 3" />
      <text
        x={LEFT_COL_W + 8}
        y={OUT_Y + ROW_TEXT_DY}
        fontSize={LABEL_FONT_SIZE}
        fontFamily={LABEL_FONT_FAMILY}
        fontWeight={LABEL_FONT_WEIGHT}
        fill={onOutputLabelClick ? '#0f766e' : '#0f172a'}
        className={onOutputLabelClick ? 'no-print cursor-pointer' : undefined}
        onClick={
          onOutputLabelClick
            ? (e) => {
                e.stopPropagation();
                onOutputLabelClick('出血量', e.clientX);
              }
            : undefined
        }
        {...fitLabelProps('出血量(ml)', LABEL_FONT_SIZE)}
      >
        出血量(ml)
      </text>
      <text
        x={LEFT_COL_W + 8}
        y={OUT_Y + OUT_ROW_H + ROW_TEXT_DY}
        fontSize={LABEL_FONT_SIZE}
        fontFamily={LABEL_FONT_FAMILY}
        fontWeight={LABEL_FONT_WEIGHT}
        fill={onOutputLabelClick ? '#0f766e' : '#0f172a'}
        className={onOutputLabelClick ? 'no-print cursor-pointer' : undefined}
        onClick={
          onOutputLabelClick
            ? (e) => {
                e.stopPropagation();
                onOutputLabelClick('尿量', e.clientX);
              }
            : undefined
        }
        {...fitLabelProps('尿量(ml)', LABEL_FONT_SIZE)}
      >
        尿量(ml)
      </text>

      {/* 出量区与监测区之间的横线保留 */}
      <line x1={0} y1={MON_Y} x2={AXIS_R_X} y2={MON_Y} stroke="#1e293b" strokeWidth="1.2" />
      {['术', '中', '监', '测'].map((ch, i) => (
        <text
          key={`mon-lbl-${i}`}
          x={LEFT_COL_W / 2}
          y={MON_Y + MON_H / 2 - 27 + i * 18}
          textAnchor="middle"
          fontSize="13"
          fontWeight="600"
          fill="#0f172a"
        >
          {ch}
        </text>
      ))}

      {/* 监测子行分隔线（监测区顶线在 MON_Y，体温行与 SPO2 行之间另画一条） */}
      <line x1={LEFT_COL_W} y1={SPO2_Y} x2={AXIS_R_X} y2={SPO2_Y} stroke="#475569" strokeWidth="0.6" strokeDasharray="4 3" />
      <line x1={LEFT_COL_W} y1={ETCO2_Y} x2={AXIS_R_X} y2={ETCO2_Y} stroke="#475569" strokeWidth="0.6" strokeDasharray="4 3" />
      <line x1={LEFT_COL_W} y1={BIS_Y} x2={AXIS_R_X} y2={BIS_Y} stroke="#475569" strokeWidth="0.6" strokeDasharray="4 3" />
      <line x1={LEFT_COL_W} y1={TIDAL_Y} x2={AXIS_R_X} y2={TIDAL_Y} stroke="#475569" strokeWidth="0.6" strokeDasharray="4 3" />
      <line x1={LEFT_COL_W} y1={AIRWAY_Y} x2={AXIS_R_X} y2={AIRWAY_Y} stroke="#475569" strokeWidth="0.6" strokeDasharray="4 3" />
      <line x1={LEFT_COL_W} y1={PEEP_Y} x2={AXIS_R_X} y2={PEEP_Y} stroke="#475569" strokeWidth="0.6" strokeDasharray="4 3" />
      {/* PEEP 下方空白子行分隔线（共 MON_BLANK_ROW_COUNT 行，逐行画虚线；顶边由曲线区实线收口） */}
      <line x1={LEFT_COL_W} y1={MON_BLANK_TOP_Y} x2={AXIS_R_X} y2={MON_BLANK_TOP_Y} stroke="#475569" strokeWidth="0.6" strokeDasharray="4 3" />
      {Array.from({ length: MON_BLANK_ROW_COUNT - 1 }).map((_, idx) => (
        <line
          key={`mon-blank-${idx}`}
          x1={LEFT_COL_W}
          y1={MON_BLANK_TOP_Y + (idx + 1) * SUB_ROW_H}
          x2={AXIS_R_X}
          y2={MON_BLANK_TOP_Y + (idx + 1) * SUB_ROW_H}
          stroke="#475569"
          strokeWidth="0.6"
          strokeDasharray="4 3"
        />
      ))}

      {/* 温度上方横线：起点从左列内侧开始，不穿过竖排「术中监测」标题格 */}
      <line x1={LEFT_COL_W} y1={MON_CHART_TOP_Y} x2={AXIS_R_X} y2={MON_CHART_TOP_Y} stroke="#1e293b" strokeWidth="1.2" />

      <text
        x={LEFT_COL_W + 5}
        y={TEMP_Y + ROW_TEXT_DY}
        fontSize={LABEL_FONT_SIZE}
        fontFamily={LABEL_FONT_FAMILY}
        fontWeight={LABEL_FONT_WEIGHT}
        fill="#0f172a"
        {...fitLabelProps('体温(℃)', LABEL_FONT_SIZE)}
      >
        体温(℃)
      </text>
      <text
        x={LEFT_COL_W + 5}
        y={SPO2_Y + ROW_TEXT_DY}
        fontSize={LABEL_FONT_SIZE}
        fontFamily={LABEL_FONT_FAMILY}
        fontWeight={LABEL_FONT_WEIGHT}
        fill="#0f172a"
        {...fitLabelProps('SPO2(%)', LABEL_FONT_SIZE)}
      >
        SPO2(%)
      </text>
      <text
        x={LEFT_COL_W + 5}
        y={ETCO2_Y + ROW_TEXT_DY}
        fontSize={LABEL_FONT_SIZE}
        fontFamily={LABEL_FONT_FAMILY}
        fontWeight={LABEL_FONT_WEIGHT}
        fill="#0f172a"
        {...fitLabelProps('ETCO2(mmHg)', LABEL_FONT_SIZE)}
      >
        ETCO2(mmHg)
      </text>
      <text
        x={LEFT_COL_W + 5}
        y={BIS_Y + ROW_TEXT_DY}
        fontSize={LABEL_FONT_SIZE}
        fontFamily={LABEL_FONT_FAMILY}
        fontWeight={LABEL_FONT_WEIGHT}
        fill="#0f172a"
        {...fitLabelProps('麻醉深度监测(BIS)', LABEL_FONT_SIZE)}
      >
        麻醉深度监测(BIS)
      </text>
      <text
        x={LEFT_COL_W + 5}
        y={TIDAL_Y + ROW_TEXT_DY}
        fontSize={LABEL_FONT_SIZE}
        fontFamily={LABEL_FONT_FAMILY}
        fontWeight={LABEL_FONT_WEIGHT}
        fill="#0f172a"
        {...fitLabelProps('潮气量(ml)', LABEL_FONT_SIZE)}
      >
        潮气量(ml)
      </text>
      <text
        x={LEFT_COL_W + 5}
        y={AIRWAY_Y + ROW_TEXT_DY}
        fontSize={LABEL_FONT_SIZE}
        fontFamily={LABEL_FONT_FAMILY}
        fontWeight={LABEL_FONT_WEIGHT}
        fill="#0f172a"
        {...fitLabelProps('气道压(cmH2O)', LABEL_FONT_SIZE)}
      >
        气道压(cmH2O)
      </text>
      <text
        x={LEFT_COL_W + 5}
        y={PEEP_Y + ROW_TEXT_DY}
        fontSize={LABEL_FONT_SIZE}
        fontFamily={LABEL_FONT_FAMILY}
        fontWeight={LABEL_FONT_WEIGHT}
        fill="#0f172a"
        {...fitLabelProps('PEEP(cmH2O)', LABEL_FONT_SIZE)}
      >
        PEEP(cmH2O)
      </text>

      {/* 操作标记上方的横线 */}
      <line x1={0} y1={OP_Y} x2={AXIS_R_X} y2={OP_Y} stroke="#1e293b" strokeWidth="1.2" />
      {/* 操作标记与治疗序号之间的横线保留 */}
      <line x1={0} y1={TX_Y} x2={AXIS_R_X} y2={TX_Y} stroke="#1e293b" strokeWidth="1.2" />
      {/* 操作标记：横向排列，占据左侧无竖线的空白区 */}
      <text x={LEFT_COL_W + 2} y={OP_Y + OP_H / 2 + 4} fontSize="12" fontWeight="600" fill="#0f172a">
        操作标记
      </text>

      {/* 治疗序号：横向排列，占据左侧无竖线的空白区 */}
      <text x={LEFT_COL_W + 2} y={TX_Y + TX_H / 2 + 4} fontSize="12" fontWeight="600" fill="#0f172a">
        治疗序号
      </text>

      <line x1={0} y1={REM_Y} x2={AXIS_R_X} y2={REM_Y} stroke="#1e293b" strokeWidth="1.2" />
      {['备', '注'].map((ch, i) => (
        <text
          key={`rem-lbl-${i}`}
          x={LEFT_COL_W / 2}
          y={REM_Y + 18 + i * 14}
          textAnchor="middle"
          fontSize="11"
          fill="#0f172a"
        >
          {ch}
        </text>
      ))}

      {/* 垂直网格线：止于 OP_Y，不穿过操作标记 / 治疗序号两行 */}
      {Array.from({ length: numCols + 1 }).map((_, idx) => {
        // 最右一条与容器外框重合，交给外框绘制，避免出现双竖线
        if (idx === numCols) return null;
        const x = GRID_X + (idx / numCols) * GRID_W;
        const isMajor = idx % 3 === 0; // 每 3 列 = 15min，15 的整数倍画实线
        return (
          <line
            key={`vgrid-${idx}`}
            x1={x}
            y1={0}
            x2={x}
            y2={OP_Y}
            stroke={isMajor ? '#64748b' : '#475569'}
            strokeWidth={isMajor ? '1' : '0.6'}
            strokeDasharray={isMajor ? undefined : '4 3'}
          />
        );
      })}

      {/* 用药 / 输液 / 输血区横线：深灰细虚线（深色结构线不变） */}
      {Array.from({ length: MED_ROW_COUNT - 1 }).map((_, idx) => (
        <line
          key={`med-row-${idx}`}
          x1={LEFT_COL_W}
          y1={MED_Y + (idx + 1) * MED_ROW_H}
          x2={AXIS_R_X}
          y2={MED_Y + (idx + 1) * MED_ROW_H}
          stroke="#475569"
          strokeWidth="0.6"
          strokeDasharray="4 3"
        />
      ))}
      {Array.from({ length: INFUSION_ROW_COUNT - 1 }).map((_, idx) => (
        <line
          key={`inf-row-${idx}`}
          x1={LEFT_COL_W}
          y1={INFUSION_Y + (idx + 1) * FLUID_ROW_H}
          x2={AXIS_R_X}
          y2={INFUSION_Y + (idx + 1) * FLUID_ROW_H}
          stroke="#475569"
          strokeWidth="0.6"
          strokeDasharray="4 3"
        />
      ))}
      {Array.from({ length: TRANSFUSION_ROW_COUNT - 1 }).map((_, idx) => (
        <line
          key={`trn-row-${idx}`}
          x1={LEFT_COL_W}
          y1={TRANSFUSION_Y + (idx + 1) * FLUID_ROW_H}
          x2={AXIS_R_X}
          y2={TRANSFUSION_Y + (idx + 1) * FLUID_ROW_H}
          stroke="#475569"
          strokeWidth="0.6"
          strokeDasharray="4 3"
        />
      ))}
    </>
  );
}
