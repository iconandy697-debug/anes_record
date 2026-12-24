from urllib.parse import urlencode
import streamlit as st
import streamlit.components.v1 as components

st.set_page_config(
    page_title="麻醉记录单演示",
    layout="wide",
    initial_sidebar_state="expanded",
)

# 建议从 st.secrets 或环境变量读取，不要硬编码在仓库里
FRONTEND_BASE_URL = st.secrets.get("FRONTEND_BASE_URL", "https://your-demo-frontend.example.com")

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
    if st.button("清除本地缓存提示", use_container_width=True):
        st.info("请在记录单工具栏执行清空/重置，或清理当前域名下的 localStorage（anesthesia_record_full_v1）。")

query = urlencode({
    "recordId": record_id.strip() or "DEMO-001",
    "embed": "streamlit",
    "readonly": "1" if mode == "readonly" else "0",
})
embed_url = f"{FRONTEND_BASE_URL.rstrip('/')}/?{query}"

st.markdown("#### 麻醉记录单交互视图")
components.iframe(src=embed_url, height=frame_height, scrolling=True)