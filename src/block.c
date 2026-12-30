void multiply(int nodes, const int *restrict rows, const int *restrict columns,
              const double *restrict values, const double *restrict x, double *restrict y) {
  for (int n=0; n<nodes; n++) {
    const int first=rows[n], end=rows[n+1];
    if (first==end) continue;
    const int i=3*n;
    const double a=x[i], b=x[i+1], c=x[i+2];
    const double *k=values+9*first;
    double p=y[i]   + k[0]*a + k[1]*b + k[2]*c;
    double q=y[i+1] + k[3]*a + k[4]*b + k[5]*c;
    double r=y[i+2] + k[6]*a + k[7]*b + k[8]*c;
    for (int t=first+1; t<end; t++) {
      k+=9;
      const int j=columns[t];
      const double d=x[j], e=x[j+1], f=x[j+2];
      p += k[0]*d + k[1]*e + k[2]*f;
      q += k[3]*d + k[4]*e + k[5]*f;
      r += k[6]*d + k[7]*e + k[8]*f;
      y[j]   += k[0]*a + k[3]*b + k[6]*c;
      y[j+1] += k[1]*a + k[4]*b + k[7]*c;
      y[j+2] += k[2]*a + k[5]*b + k[8]*c;
    }
    y[i]=p;
    y[i+1]=q;
    y[i+2]=r;
  }
}
