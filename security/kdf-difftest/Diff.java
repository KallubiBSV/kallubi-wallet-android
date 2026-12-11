import org.bouncycastle.crypto.digests.SHA256Digest;
import org.bouncycastle.crypto.generators.PKCS5S2ParametersGenerator;
import org.bouncycastle.crypto.generators.SCrypt;
import org.bouncycastle.crypto.params.KeyParameter;
import java.nio.file.*; import java.util.*;
/** Gleiche Aufrufe und gleiche Hex-Umwandlung wie KallubiKdfModule.kt; vergleicht mit noble. */
public class Diff {
  static String hex(byte[] b){ char[] c=new char[b.length*2]; String d="0123456789abcdef"; for(int i=0;i<b.length;i++){int v=b[i]&0xff;c[2*i]=d.charAt(v>>>4);c[2*i+1]=d.charAt(v&15);} return new String(c);}
  static byte[] unhex(String s){ if(s.length()%2!=0) throw new IllegalArgumentException(); byte[] o=new byte[s.length()/2]; for(int i=0;i<o.length;i++){int hi=Character.digit(s.charAt(2*i),16),lo=Character.digit(s.charAt(2*i+1),16); if(hi<0||lo<0) throw new IllegalArgumentException(); o[i]=(byte)((hi<<4)|lo);} return o;}
  public static void main(String[] a) throws Exception {
    int ok=0,bad=0; long ts=0,tp=0; int ns=0,np=0;
    for(String line: Files.readAllLines(Paths.get("cases.tsv"))){
      if(line.isEmpty()) continue; String[] f=line.split("\t",-1);
      byte[] pw=unhex(f[1]), salt=unhex(f[2]); int x=Integer.parseInt(f[3]), dk=Integer.parseInt(f[4]); String got;
      long t0=System.nanoTime();
      if(f[0].equals("s")){ got=hex(SCrypt.generate(pw,salt,1<<x,8,1,dk)); if(x==15){ts+=System.nanoTime()-t0;ns++;} }
      else { PKCS5S2ParametersGenerator g=new PKCS5S2ParametersGenerator(new SHA256Digest()); g.init(pw,salt,x); got=hex(((KeyParameter)g.generateDerivedParameters(dk*8)).getKey()); if(x==50000){tp+=System.nanoTime()-t0;np++;} }
      if(got.equals(f[5])) ok++; else { bad++; System.out.println("ABWEICHUNG "+f[0]+" "+x); }
    }
    System.out.println("gleich="+ok+" abweichend="+bad);
    System.out.printf("JVM scrypt N=2^15: %.0f ms/Fall (%d), PBKDF2 50000: %.0f ms/Fall (%d)%n", ts/1e6/Math.max(ns,1), ns, tp/1e6/Math.max(np,1), np);
  }
}
