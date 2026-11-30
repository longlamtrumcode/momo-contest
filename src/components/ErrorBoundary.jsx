import { Component } from 'react';

export default class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="crash" role="alert">
        <h1>Có lỗi khi hiển thị</h1>
        <p>Chưa có kết luận nào về nội dung của bạn. Đừng chuyển tiền khi chưa xác minh qua kênh chính thức.</p>
        <button className="primary-button" type="button" onClick={() => window.location.reload()}>Tải lại trang</button>
      </div>
    );
  }
}
