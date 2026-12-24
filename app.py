from pathlib import Path
import streamlit as st

st.set_page_config(
    page_title="麻醉记录单演示",
    layout="wide",
    initial_sidebar_state="expanded",
)

dist_dir = Path(__file__).resolve().parent / "dist"
index_file = dist_dir / "index.html"

with st.sidebar:
    st.markdown("### 麻醉记录单展示壳")
    record_id = st.text_input("示例记录编号", value="DEMO-001")
    mode = st.selectbox(
        "演示模式",
        options=["demo_local", "readonly"],
        format_func=lambda x: "本地演示（localStorage）" if x == "demo_local" else "只读预览",
    )
    frame_height = st.slider("画布高度 (px)", min_value=720, max_value=1400, value=980, step=40)

    st.caption("公网演示默认使用脱敏示例数据；浏览器内打印请使用记录单自带打印按钮。")
    if st.button("清除本地缓存提示", width="stretch"):
        st.info("请在记录单工具栏执行清空/重置，或清理当前域名下的 localStorage（anesthesia_record_full_v1）。")

st.markdown("#### 麻醉记录单交互视图")

if index_file.exists():
    st.iframe(index_file, height=frame_height)
else:
    st.error(f"未找到 {index_file}，请确认仓库 dist 目录下包含 index.html。")
