import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { BackupPage } from "./BackupPage";
import "./styles.css";
import "./preferences.css";

// Keep recovery independent of App's computed statistics and context providers.
class RecoveryBoundary extends React.Component<React.PropsWithChildren> {
  state = {failed:false, recovering:false};
  private lock = {current:false};
  static getDerivedStateFromError() { return {failed:true}; }
  render() {
    if(!this.state.failed) return this.props.children;
    return <main className="page-wrap">
      <section role="alert" className="panel empty-state">
        <h2>暂时无法显示学习页面</h2>
        <p>可以重新打开应用，或从本机备份恢复学习记录。</p>
        <button className="primary-button" onClick={()=>window.location.reload()}>重新读取</button>
        {!this.state.recovering && <button className="secondary-button"
          onClick={()=>this.setState({recovering:true})}>从备份恢复</button>}
      </section>
      {this.state.recovering && <BackupPage emergency lock={this.lock}/>}
    </main>;
  }
}

createRoot(document.getElementById("root")!).render(<React.StrictMode><RecoveryBoundary><App /></RecoveryBoundary></React.StrictMode>);
